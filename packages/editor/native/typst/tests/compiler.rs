use std::{fs, path::Path, process::Command};

use serde_json::{Value, json};

fn compile(root: &Path, source: &str) -> Value {
    fs::write(root.join("input/main.typ"), source).unwrap();
    let receipt = root.join("typst-result.json");
    if receipt.exists() {
        fs::remove_file(&receipt).unwrap();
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

#[test]
fn only_staged_inputs_and_approved_packages_can_compile() {
    let workspace = tempfile::tempdir().unwrap();
    let root = workspace.path();
    for directory in ["input", "packages", "output"] {
        fs::create_dir(root.join(directory)).unwrap();
    }
    fs::write(
        root.join("typst-request.json"),
        json!({"entry": "main.typ", "packages": [], "date": "2026-11-22"}).to_string(),
    )
    .unwrap();

    let source = "#let chapter = \"chapter\" + \".typ\"\n#include chapter";
    let missing = compile(root, source);
    assert_eq!(missing["state"], "missing");
    assert_eq!(missing["missingPaths"], json!(["chapter.typ"]));
    let package = compile(root, "#import \"@preview/showybox:2.0.4\": *");
    assert_eq!(package["state"], "missing");
    assert_eq!(
        package["missingPackages"],
        json!([{"name":"showybox","version":"2.0.4"}])
    );

    let first = root.join("packages/first/1.0.0");
    fs::create_dir_all(&first).unwrap();
    fs::write(
        first.join("typst.toml"),
        "[package]\nname='first'\nversion='1.0.0'\nentrypoint='lib.typ'",
    )
    .unwrap();
    fs::write(
        first.join("lib.typ"),
        "#import \"@preview/second:2.0.0\": *",
    )
    .unwrap();
    fs::write(
        root.join("typst-request.json"),
        json!({
            "entry":"main.typ", "date":"2026-11-22", "packages":[{"name":"first","version":"1.0.0"}]
        })
        .to_string(),
    )
    .unwrap();
    let transitive = compile(root, "#import \"@preview/first:1.0.0\": *");
    assert_eq!(transitive["state"], "missing", "{transitive}");
    assert_eq!(
        transitive["missingPackages"],
        json!([{"name":"second","version":"2.0.0"}])
    );

    // This module is valid Wasm even when all of its bytes are produced in memory.
    let plugin = compile(
        root,
        "#let f = std.plugin\n#let module = f(bytes((0,97,115,109,1,0,0,0)))",
    );
    assert_eq!(plugin["state"], "failed");
    assert!(!root.join("output/document.pdf").exists());

    fs::write(
        root.join("input/chapter.typ"),
        "Independent research $x^2$.",
    )
    .unwrap();
    let done = compile(root, source);
    assert_eq!(done["state"], "complete", "{done}");
    assert!(
        done["inputs"]
            .as_array()
            .unwrap()
            .contains(&json!("chapter.typ"))
    );
    assert!(
        fs::read(root.join("output/document.pdf"))
            .unwrap()
            .starts_with(b"%PDF-")
    );
}
