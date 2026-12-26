# ResoStretch 
Stretched resolutions (4:3, 5:4, 16:10...) with one click — Electron + koffi (Windows API 'ChangeDisplaySettingsEx').

 ## Launch / compile (Windows)
	 npm install 
	 npx electron. # test
	 npx electron-builder --win portable --x64# -> dist/ResoStretch.exe
 (removes the 'electronDist' line from package.json so that electron-builder downloads Electron itself)

 'win32.js' contains a fake backend outside Windows to test the interface.