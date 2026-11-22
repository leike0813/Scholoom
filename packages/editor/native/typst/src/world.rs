use std::{
    collections::{BTreeSet, HashMap},
    fs, io,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};

use typst::{
    Library, LibraryExt, World,
    diag::{FileError, FileResult},
    foundations::{Binding, Bytes, Datetime, Scope},
    syntax::{FileId, Source, VirtualPath},
    text::{Font, FontBook},
    utils::LazyHash,
};

use crate::{
    fonts::Fonts,
    model::{Diagnostic, PackageRef, Request, ResultOutput},
};

#[derive(Default)]
struct Files {
    data: HashMap<FileId, Bytes>,
    inputs: BTreeSet<String>,
    used: BTreeSet<PackageRef>,
    missing: BTreeSet<String>,
    missing_packages: BTreeSet<PackageRef>,
    bytes: usize,
    limit: bool,
}

pub struct CompilerWorld {
    library: LazyHash<Library>,
    fonts: Fonts,
    entry: FileId,
    date: Datetime,
    approved: BTreeSet<PackageRef>,
    files: Mutex<Files>,
}

fn logical_path(path: &Path) -> bool {
    let Some(name) = path.to_str() else {
        return false;
    };
    !name.is_empty()
        && name.len() <= 1024
        && !name.contains(':')
        && !name.chars().any(char::is_control)
        && (cfg!(windows) || !name.contains('\\'))
        && path
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
}

// All paths start at the private job directory. Reject links in every component.
fn regular_file(path: &Path) -> io::Result<fs::Metadata> {
    let mut current = PathBuf::new();
    for component in path.components() {
        current.push(component);
        let metadata = fs::symlink_metadata(&current)?;
        if metadata.is_symlink() {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        if current == path {
            return if metadata.is_file() {
                Ok(metadata)
            } else {
                Err(io::ErrorKind::PermissionDenied.into())
            };
        }
        if !metadata.is_dir() {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
    }
    Err(io::ErrorKind::InvalidInput.into())
}

impl CompilerWorld {
    pub fn new(request: &Request) -> Result<Self, String> {
        if !logical_path(Path::new(&request.entry)) {
            return Err("invalid compiler inputs".into());
        }
        let parts: Vec<_> = request.date.split('-').collect();
        let date = match parts.as_slice() {
            [year, month, day] => year
                .parse()
                .ok()
                .zip(month.parse().ok())
                .zip(day.parse().ok())
                .and_then(|((y, m), d)| Datetime::from_ymd(y, m, d)),
            _ => None,
        }
        .ok_or("invalid compiler date")?;
        let mut library = Library::default();
        let mut scope = Scope::new();
        for (name, binding) in library.global.scope().iter() {
            if name.as_str() != "plugin" {
                scope.bind(name.clone(), binding.clone());
            }
        }
        library.global = library.global.with_scope(scope);
        library.std = Binding::detached(library.global.clone());
        Ok(Self {
            library: LazyHash::new(library),
            fonts: Fonts::load(),
            entry: FileId::new(None, VirtualPath::new(&request.entry)),
            date,
            approved: request.packages.iter().cloned().collect(),
            files: Mutex::default(),
        })
    }

    pub fn evidence(&self, receipt: &mut ResultOutput) {
        let files = self.files.lock().unwrap();
        receipt.inputs.extend(files.inputs.iter().cloned());
        receipt.packages.extend(files.used.iter().cloned());
        if files.limit {
            receipt.push_diagnostic(Diagnostic::new("resourceLimit", "Typst 编译输入超过限制。"));
        } else {
            receipt.missing_paths.extend(files.missing.iter().cloned());
            receipt
                .missing_packages
                .extend(files.missing_packages.iter().cloned());
        }
    }
}

impl World for CompilerWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }
    fn book(&self) -> &LazyHash<FontBook> {
        &self.fonts.book
    }
    fn main(&self) -> FileId {
        self.entry
    }
    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.get(index)
    }
    fn today(&self, _: Option<i64>) -> Option<Datetime> {
        Some(self.date)
    }
    fn source(&self, id: FileId) -> FileResult<Source> {
        let bytes = self.file(id)?;
        let text = std::str::from_utf8(bytes.as_slice()).map_err(|_| FileError::InvalidUtf8)?;
        Ok(Source::new(id, text.trim_start_matches('\u{feff}').into()))
    }
    fn file(&self, id: FileId) -> FileResult<Bytes> {
        let mut files = self.files.lock().unwrap();
        if let Some(bytes) = files.data.get(&id) {
            return Ok(bytes.clone());
        }
        let relative = id.vpath().as_rootless_path();
        if !logical_path(relative) {
            return Err(FileError::AccessDenied);
        }
        let name = relative.to_string_lossy().replace('\\', "/");
        let root = if let Some(spec) = id.package() {
            if spec.namespace.as_str() != "preview"
                || !logical_path(Path::new(spec.name.as_str()))
                || spec.name.contains('/')
                || spec.name.contains('\\')
            {
                return Err(FileError::AccessDenied);
            }
            let package = PackageRef {
                name: spec.name.to_string(),
                version: spec.version.to_string(),
            };
            if !self.approved.contains(&package) {
                if files.missing_packages.len() >= 32 {
                    files.limit = true;
                } else {
                    files.missing_packages.insert(package);
                }
                return Err(FileError::AccessDenied);
            }
            let root = Path::new("packages")
                .join(&package.name)
                .join(&package.version);
            files.used.insert(package);
            root
        } else {
            PathBuf::from("input")
        };
        let path = root.join(relative);
        let metadata = regular_file(&path).map_err(|err| {
            if err.kind() == io::ErrorKind::NotFound && id.package().is_none() {
                if files.missing.len() >= 100 {
                    files.limit = true;
                } else {
                    files.missing.insert(name.clone());
                }
            }
            FileError::from_io(err, relative)
        })?;
        if metadata.len() > 8 * 1024 * 1024
            || files.bytes + metadata.len() as usize > 32 * 1024 * 1024
            || files.data.len() >= 2048
            || (id.package().is_none() && files.inputs.len() >= 100)
        {
            files.limit = true;
            return Err(FileError::Other(Some(
                "compiler input limit exceeded".into(),
            )));
        }
        let data = fs::read(path).map_err(|e| FileError::from_io(e, relative))?;
        files.bytes += data.len();
        let bytes = Bytes::new(data);
        if id.package().is_none() {
            files.inputs.insert(name);
        }
        files.data.insert(id, bytes.clone());
        Ok(bytes)
    }
}
