mod fonts;
mod model;
mod world;

use std::{env, error::Error, fs, io::Write, process::ExitCode};

use model::{Diagnostic, Request, ResultOutput, State};
use typst::{
    World,
    diag::{Severity, SourceDiagnostic},
    layout::PagedDocument,
    syntax::package::PackageVersion,
};
use world::CompilerWorld;

fn diagnostic(world: &CompilerWorld, source: SourceDiagnostic) -> Diagnostic {
    let code = match source.severity {
        Severity::Error => "typstError",
        Severity::Warning => "typstWarning",
    };
    let mut result = Diagnostic::new(code, source.message.to_string());
    if let Some(id) = source.span.id() {
        let relative = id
            .vpath()
            .as_rootless_path()
            .to_string_lossy()
            .replace('\\', "/");
        result = result.with_path(match id.package() {
            Some(package) => format!("{package}/{relative}"),
            None => relative,
        });
        if let Ok(file) = world.source(id)
            && let Some(range) = file.range(source.span)
            && let Some(index) = file.lines().byte_to_line(range.start)
        {
            result = result.with_line(index as u32 + 1);
        }
    }
    result
}

fn compile(request: &Request, result: &mut ResultOutput) -> Result<(), Box<dyn Error>> {
    if request.packages.len() > 32 {
        result.push_diagnostic(Diagnostic::new("resourceLimit", "Typst 包依赖超过 32 个。"));
        return Ok(());
    }
    let world = CompilerWorld::new(request)?;
    let warnings = typst::compile::<PagedDocument>(&world);
    for item in warnings.warnings {
        result.push_diagnostic(diagnostic(&world, item));
    }
    world.evidence(result);
    if result.diagnostics.iter().any(|d| d.code == "resourceLimit") {
        return Ok(());
    }
    if !result.missing_paths.is_empty() || !result.missing_packages.is_empty() {
        result.state = State::Missing;
        return Ok(());
    }
    let pdf = warnings
        .output
        .and_then(|doc| typst_pdf::pdf(&doc, &Default::default()));
    match pdf {
        Ok(bytes) => {
            if bytes.is_empty() || bytes.len() > 64 * 1024 * 1024 {
                result
                    .push_diagnostic(Diagnostic::new("resourceLimit", "Typst PDF 超过产物限制。"));
            } else {
                fs::File::create_new("output/document.pdf")?.write_all(&bytes)?;
                result.state = State::Complete;
            }
        }
        Err(errors) => {
            for item in errors {
                result.push_diagnostic(diagnostic(&world, item));
            }
        }
    }
    Ok(())
}

fn run() -> Result<(), Box<dyn Error>> {
    let version = PackageVersion::compiler().to_string();
    let mut args = env::args_os().skip(1);
    if let Some(arg) = args.next() {
        if arg == "--version" && args.next().is_none() {
            println!("{version}");
            return Ok(());
        }
        return Err("unexpected compiler argument".into());
    }
    let request_file = "typst-request.json";
    if fs::symlink_metadata(request_file)?.is_symlink() || fs::metadata(request_file)?.len() > 65536
    {
        return Err("invalid compiler request".into());
    }
    let request: Request = serde_json::from_slice(&fs::read(request_file)?)?;
    let mut result = ResultOutput::new(version);
    if let Err(error) = compile(&request, &mut result) {
        result.push_diagnostic(Diagnostic::new("typstError", error.to_string()));
    }
    let mut receipt = fs::File::create_new("typst-result.json")?;
    serde_json::to_writer(&mut receipt, &result)?;
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
