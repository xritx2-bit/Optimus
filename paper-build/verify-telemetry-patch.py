from zipfile import ZipFile
from pathlib import Path

root = Path(__file__).resolve().parent
with ZipFile(root / "Optimus-2.1.0-installed.jar") as original, ZipFile(root / "Optimus-2.1.1-telemetry-candidate.jar") as candidate:
    old = {n: original.read(n) for n in original.namelist() if not n.endswith("/")}
    new = {n: candidate.read(n) for n in candidate.namelist() if not n.endswith("/")}
    assert old.keys() == new.keys(), "Unexpected changes to JAR contents"
    changes = {n for n in old if old[n] != new[n]}
    assert changes == {"optimus/Pulse.class"}, f"Unexpected modified entries: {changes}"
    print("Verified: only the Pulse telemetry class changed.")
