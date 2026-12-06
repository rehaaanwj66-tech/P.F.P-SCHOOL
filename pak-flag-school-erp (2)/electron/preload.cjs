const {contextBridge} = require('electron');

contextBridge.exposeInMainWorld('pakFlagDesktop', {
  platform: process.platform,
  isDesktopApp: true,
});
