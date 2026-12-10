# PyInstaller spec for the Bingo Cards engine of PHASES CHRISTMAS APP.
# Build (from this folder):  .venv\Scripts\python.exe -m PyInstaller --noconfirm --clean phases_bingo_engine.spec
# Output: dist/phases_bingo_engine/phases_bingo_engine.exe (+ its libraries). electron-builder copies the folder
# into the app as resources/engine. It is a hidden helper (console subsystem for stdin/stdout pipes; the app starts
# it with windowsHide, so no window ever appears).
from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs

datas = [("phases_bingo/assets", "phases_bingo/assets")]
datas += collect_data_files("pypdfium2") + collect_data_files("pypdfium2_raw")
binaries = collect_dynamic_libs("pypdfium2_raw")

a = Analysis(
    ["engine_server.py"],
    pathex=["."],
    binaries=binaries,
    datas=datas,
    hiddenimports=["reportlab.graphics.barcode", "PIL.PngImagePlugin", "PIL.JpegImagePlugin", "pypdfium2_raw"],
    hookspath=[],
    runtime_hooks=[],
    excludes=["tkinter", "unittest", "pypdf", "numpy", "PySide6", "PyQt5", "PyQt6", "matplotlib", "IPython", "pytest"],
    noarchive=False,
)
pyz = PYZ(a.pure, a.zipped_data)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="phases_bingo_engine",
    icon="phases_bingo/assets/app.ico",
    version="engine_version_info.txt",
    console=True,
    debug=False,
    strip=False,
    upx=False,
)
coll = COLLECT(exe, a.binaries, a.zipfiles, a.datas, strip=False, upx=False, name="phases_bingo_engine")
