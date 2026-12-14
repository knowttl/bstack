import ast
import re
import sys
from pathlib import Path

FEATURE_ROOT = "app/features"
REGISTRY = "app/registry.py"
OUTSIDE_FEATURES = {"app/__init__.py", "app/main.py", REGISTRY, f"{FEATURE_ROOT}/__init__.py"}

source_files = sorted(path.as_posix() for path in Path("app").rglob("*.py"))
features = sorted(path.name for path in Path(FEATURE_ROOT).iterdir() if path.is_dir() and path.name != "__pycache__")
entries = ", ".join(f'"{name}": {name}' for name in features)
generated = f"from app.features import {', '.join(features)}\n\nFEATURES = {{{entries}}}\n"


def cross_feature_diagnostics(file: str) -> list[str]:
    match = re.fullmatch(r"app/features/([^/]+)/.+", file)
    if not match:
        return []
    owner = match.group(1)
    tree = ast.parse(Path(file).read_text(encoding="utf-8"), filename=file)
    found: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                target = re.match(r"app\.features\.([^.]+)", alias.name)
                if target and target.group(1) != owner:
                    found.append(
                        f"{file}:{node.lineno}: cross-feature-import: {owner} imports sibling feature {target.group(1)}. Use app/protocol/__init__.py."
                    )
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if node.level == 0:
                target = re.match(r"app\.features\.([^.]+)", module)
                if target and target.group(1) != owner:
                    found.append(
                        f"{file}:{node.lineno}: cross-feature-import: {owner} imports sibling feature {target.group(1)}. Use app/protocol/__init__.py."
                    )
                elif module == "app.features":
                    for alias in node.names:
                        if alias.name != owner:
                            found.append(
                                f"{file}:{node.lineno}: cross-feature-import: {owner} imports sibling feature {alias.name}. Use app/protocol/__init__.py."
                            )
            elif node.level >= 2:
                candidate = module.split(".")[0] if module else (node.names[0].name if node.names else "")
                if candidate and candidate != owner:
                    found.append(
                        f"{file}:{node.lineno}: cross-feature-import: {owner} imports sibling feature {candidate}. Use app/protocol/__init__.py."
                    )
    return found


if "--write" in sys.argv:
    Path(REGISTRY).write_text(generated)
else:
    diagnostics = [
        f"{file}:1: layout-convention: {file} is outside the feature folders. Use {FEATURE_ROOT}/<feature>/{Path(file).name}."
        for file in source_files
        if file not in OUTSIDE_FEATURES and not re.fullmatch(r"app/features/[^/]+/.+", file)
    ]
    for file in source_files:
        diagnostics.extend(cross_feature_diagnostics(file))
    if Path(REGISTRY).read_text() != generated:
        diagnostics.append(f"{REGISTRY}:1: registry-stale: {REGISTRY} does not match the folders under {FEATURE_ROOT}. Use python3 layout.py --write.")
    for diagnostic in diagnostics:
        print(diagnostic)
    sys.exit(1 if diagnostics else 0)
