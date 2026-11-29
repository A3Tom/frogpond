"""ZIP a verified extension directory without filesystem timestamps or permissions."""

import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def package_extension(source: Path, destination: Path) -> None:
    if source.is_symlink() or not source.is_dir():
        raise ValueError("Extension source must be a real directory")
    source = source.resolve()
    if not (source / "manifest.json").is_file():
        raise ValueError("Extension source must contain manifest.json at its root")
    if source in destination.resolve().parents:
        raise ValueError("Write the archive outside the extension directory")

    files = []
    for entry in sorted(source.rglob("*")):
        if entry.is_symlink():
            raise ValueError("Extension symlinks cannot be packaged")
        if entry.is_dir():
            continue
        if not entry.is_file():
            raise ValueError("Extension resources must be regular files")
        files.append(entry)

    with ZipFile(destination, "x", compression=ZIP_DEFLATED) as archive:
        for entry in files:
            info = ZipInfo(entry.relative_to(source).as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, entry.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)

    with ZipFile(destination) as archive:
        if archive.testzip() is not None:
            raise ValueError("Archive integrity check failed")
    print(f"Packaged {destination.name}: {len(files)} files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    arguments = parser.parse_args()
    package_extension(arguments.source, arguments.destination)
