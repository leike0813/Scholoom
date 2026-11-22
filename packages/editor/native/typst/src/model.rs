use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Request {
    pub entry: String,
    pub packages: Vec<PackageRef>,
    pub date: String,
}

#[derive(Debug, Clone, Eq, PartialEq, Ord, PartialOrd, Hash, Serialize, Deserialize)]
pub struct PackageRef {
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, Copy, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Complete,
    Missing,
    Failed,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultOutput {
    pub state: State,
    pub compiler_version: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub missing_paths: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub missing_packages: Vec<PackageRef>,
    pub inputs: Vec<String>,
    pub packages: Vec<PackageRef>,
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
}

impl ResultOutput {
    pub fn new(compiler_version: String) -> Self {
        Self {
            state: State::Failed,
            compiler_version,
            missing_paths: Vec::new(),
            missing_packages: Vec::new(),
            inputs: Vec::new(),
            packages: Vec::new(),
            diagnostics: Vec::new(),
        }
    }

    pub fn push_diagnostic(&mut self, diagnostic: Diagnostic) {
        if self.diagnostics.len() >= MAX_DIAGNOSTICS {
            return;
        }

        let duplicate = self.diagnostics.iter().any(|existing| {
            existing.code == diagnostic.code
                && existing.path == diagnostic.path
                && existing.line == diagnostic.line
                && existing.message == diagnostic.message
        });
        if !duplicate {
            self.diagnostics.push(diagnostic);
        }
    }
}

pub const MAX_DIAGNOSTICS: usize = 100;

impl Diagnostic {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: truncate(message.into()),
            path: None,
            line: None,
        }
    }

    pub fn with_path(mut self, path: impl Into<String>) -> Self {
        self.path = Some(path.into());
        self
    }

    pub fn with_line(mut self, line: u32) -> Self {
        self.line = Some(line);
        self
    }
}

fn truncate(mut message: String) -> String {
    const MAX_MESSAGE_BYTES: usize = 4096;
    if message.len() > MAX_MESSAGE_BYTES {
        let mut boundary = MAX_MESSAGE_BYTES;
        while !message.is_char_boundary(boundary) {
            boundary -= 1;
        }
        message.truncate(boundary);
    }
    message
}
