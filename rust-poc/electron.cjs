const {app,BrowserWindow}=require('electron')
const path=require('node:path')
const stress=process.argv.includes('--stress')
app.setPath('userData',path.join(__dirname,'profile','electron'))
app.whenReady().then(()=>{
  const win=new BrowserWindow({show:!stress,width:1280,height:720,useContentSize:true,resizable:false,autoHideMenuBar:true,webPreferences:{backgroundThrottling:false}})
  win.webContents.on('console-message',(details)=>{
    console.log(details.message)
    if(details.message.startsWith('frames=')||details.message==='COMPLETE')app.quit()
    if(details.message.startsWith('FAILED'))app.exit(1)
  })
  win.loadFile(path.join(__dirname,'silk.html'),{search:stress?(process.argv.includes('--separate')?'separate':'stress'):'bench'})
  setTimeout(()=>app.exit(1),stress?55000:20000)
})
