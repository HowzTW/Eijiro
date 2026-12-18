import Cocoa

let app=NSApplication.shared
app.setActivationPolicy(.accessory)
let meter=Meter()
meter.start()
app.run()
