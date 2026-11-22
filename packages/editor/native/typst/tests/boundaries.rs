use std::{fs, path::Path, process::Command};

use serde_json::{Value, json};

/// Boundary values registered by the private Typst worker in `src/world.rs`.
/// Each case stays one unit above the registered maximum.
const MAX_INPUT_FILE_BYTES: u64 = 8 * 1024 * 1024;
const MAX_INPUT_FILES: usize = 100;
const MAX_REQUEST_PACKAGES: usize = 32;

fn request(packages: Value) -> Value {
    json!({"entry": "main.typ", "packages": packages, "date": "2026-11-22"})
}

fn fixture(request: &Value) -> (tempfile::TempDir, std::path::PathBuf) {
    let workspace = tempfile::tempdir().unwrap();
    let root = workspace.path().to_path_buf();
    for directory in ["input", "packages", "output"] {
        fs::create_dir(root.join(directory)).unwrap();
    }
    fs::write(
        root.join("typst-request.json"),
        serde_json::to_vec(request).unwrap(),
    )
    .unwrap();
    (workspace, root)
}

fn compile(root: &Path, source: &str) -> Value {
    fs::write(root.join("input/main.typ"), source).unwrap();
    run(root)
}

fn run(root: &Path) -> Value {
    let receipt = root.join("typst-result.json");
    if receipt.exists() {
        fs::remove_file(&receipt).unwrap();
    }
    let document = root.join("output/document.pdf");
    if document.exists() {
        fs::remove_file(&document).unwrap();
    }

    let output = Command::new(env!("CARGO_BIN_EXE_scholoom-typst"))
        .current_dir(root)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&fs::read(receipt).unwrap()).unwrap()
}

fn assert_rejected(root: &Path, result: &Value) {
    assert_eq!(result["state"], "failed", "{result}");
    assert!(
        !root.join("output/document.pdf").exists(),
        "rejected input must not publish a document"
    );
}

fn has_code(result: &Value, code: &str) -> bool {
    result["diagnostics"]
        .as_array()
        .is_some_and(|items| items.iter().any(|item| item["code"] == code))
}

#[cfg(unix)]
#[test]
fn symlinked_file_outside_the_project_is_rejected() {
    use std::os::unix::fs::symlink;

    let (_workspace, root) = fixture(&request(json!([])));
    let outside = tempfile::tempdir().unwrap();
    let secret = outside.path().join("secret.typ");
    fs::write(&secret, "OUT_OF_SCOPE_SECRET").unwrap();
    symlink(&secret, root.join("input/leak.typ")).unwrap();

    let result = compile(&root, "#include \"leak.typ\"");
    assert_rejected(&root, &result);
    assert!(
        !serde_json::to_string(&result)
            .unwrap()
            .contains("OUT_OF_SCOPE_SECRET"),
        "{result}"
    );
}

#[cfg(unix)]
#[test]
fn symlinked_directory_outside_the_project_is_rejected() {
    use std::os::unix::fs::symlink;

    let (_workspace, root) = fixture(&request(json!([])));
    let outside = tempfile::tempdir().unwrap();
    fs::write(outside.path().join("part.typ"), "OUT_OF_SCOPE_SECRET").unwrap();
    symlink(outside.path(), root.join("input/shared")).unwrap();

    let result = compile(&root, "#include \"shared/part.typ\"");
    assert_rejected(&root, &result);
}

#[test]
fn oversized_input_file_is_rejected() {
    let (_workspace, root) = fixture(&request(json!([])));
    let entry = fs::File::create(root.join("input/main.typ")).unwrap();
    entry.set_len(MAX_INPUT_FILE_BYTES + 1).unwrap();
    drop(entry);

    let result = run(&root);
    assert_rejected(&root, &result);
    assert!(has_code(&result, "resourceLimit"), "{result}");
}

#[test]
fn too_many_input_files_are_rejected() {
    let (_workspace, root) = fixture(&request(json!([])));
    let mut source = String::new();
    for index in 0..MAX_INPUT_FILES {
        let name = format!("part-{index}.typ");
        fs::write(root.join("input").join(&name), format!("= Part {index}\n")).unwrap();
        source.push_str(&format!("#include \"{name}\"\n"));
    }

    let result = compile(&root, &source);
    assert_rejected(&root, &result);
    assert!(has_code(&result, "resourceLimit"), "{result}");
}

#[test]
fn too_many_requested_packages_are_rejected() {
    let packages: Vec<Value> = (0..=MAX_REQUEST_PACKAGES)
        .map(|index| json!({"name": format!("pkg{index}"), "version": "1.0.0"}))
        .collect();
    let (_workspace, root) = fixture(&request(Value::Array(packages)));
    fs::write(root.join("input/main.typ"), "= Bounded").unwrap();

    let result = run(&root);
    assert_rejected(&root, &result);
    assert!(has_code(&result, "resourceLimit"), "{result}");
}

#[test]
fn plugin_stays_unreachable_under_alternate_names() {
    let (_workspace, root) = fixture(&request(json!([])));
    let module = "bytes((0, 97, 115, 109, 1, 0, 0, 0))";
    let sources = [
        format!("#let plugin_module = plugin({module})"),
        format!("#let loader = plugin\n#let plugin_module = loader({module})"),
        format!("#let loader = std.plugin\n#let plugin_module = loader({module})"),
        format!("#let globals = dict(std)\n#let plugin_module = globals.at(\"plugin\")({module})"),
    ];

    for source in sources {
        let result = compile(&root, &source);
        assert_eq!(result["state"], "failed", "{source}\n{result}");
        assert!(
            !root.join("output/document.pdf").exists(),
            "plugin probe must not publish a document: {source}"
        );
    }
}
