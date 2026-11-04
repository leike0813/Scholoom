"""Keep third-party parser diagnostics out of the source CLI's JSON channel."""
import contextlib
import importlib.util
import json
import sys


def main():
    script = sys.argv[1]
    sys.argv = [script, *sys.argv[2:]]
    stdout = sys.stdout
    with contextlib.redirect_stdout(sys.stderr):
        spec = importlib.util.spec_from_file_location("literature_source_cli", script)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        # The pinned runtime publishes results through _print; all parser logs go to stderr.
        module._print = lambda payload: print(json.dumps(payload, ensure_ascii=False), file=stdout)
        return module.main()


if __name__ == "__main__":
    raise SystemExit(main())
