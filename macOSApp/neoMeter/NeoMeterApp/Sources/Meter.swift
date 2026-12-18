import Cocoa
import ServiceManagement
struct TaskInfo {
 let pid:Int32, name:String, cpu:Double, mb:Double
 var line:String { String(format:"%5.1f%%    %5.0f MB    ",cpu,mb)+name+"  ·  \(pid)" }
}
struct Point {
 let date:Date, cpu:Int, ram:Int, pressure:Int32, rate:Double, leader:String, hog:String
}
func gb(_ b:UInt64)->String {String(format:"%.1f",Double(b)/1073741824)}
func dot(_ p:Int32)->String {p==4 ? "🔴" : p==2 ? "🟡" : p==1 ? "🟢" : "⚪️"}
class Meter:NSObject, NSMenuDelegate {
 var center: CenterSample?
 var reminder = MemoryReminder()
 var restarting: UInt64?
 let bar=NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
 let menu=NSMenu()
 var rows=[Row](repeating:Row(),count:4096), last=Stats(), prev=[Int32:(UInt64,UInt64)]()
 var tasks=[TaskInfo](), history=[Point](), clock=0.0, streak=0, warned=Date.distantPast
 var headline=NSMenuItem(), detail=NSMenuItem(), diagnosis=NSMenuItem(), banner:NSPanel?
 var alerts:Bool { !UserDefaults.standard.bool(forKey:"mute") }
 var summary="", memory="", advice=""
 func start(){
  menu.delegate=self;bar.menu=menu
  bar.button?.font = .monospacedDigitSystemFont(ofSize:12,weight:.medium)
  tick()
  let timer=Timer(timeInterval:5,repeats:true){[weak self] _ in self?.tick()}
  timer.tolerance=0.5;RunLoop.main.add(timer,forMode:.common)
 }
 func tick(){
  var s=Stats()
  let n=Int(sample(&s,&rows,4096))
  guard n>=0,s.ram>0 else {bar.button?.title="NeoMeter ?";return}
  let now=ProcessInfo.processInfo.systemUptime,dt=now-clock
  let valid=clock>0 && dt>0 && dt<20 && s.total>last.total && s.busy>=last.busy
  let cpu=valid ? min(100,Int(100*(s.busy-last.busy)/(s.total-last.total))) : 0
  let ram=min(100,Int(s.used*100/s.ram))
  let rate=valid && s.outs>=last.outs ? Double(s.outs-last.outs)/1048576/dt : 0
  var next=[Int32:(UInt64,UInt64)](), list=[TaskInfo]()
  for i in 0..<n {
   let a=rows[i], old=prev[a.pid]
   next[a.pid]=(a.stamp,a.time)
   var pct=0.0
   if valid,let old,old.0==a.stamp,a.time>=old.1 {pct=Double(a.time-old.1)/1e7/dt}
   let name=withUnsafeBytes(of:&rows[i].name){String(decoding:$0.prefix(while:{$0 != 0}),as:UTF8.self)}
   list.append(TaskInfo(pid:a.pid,name:name.isEmpty ? "程序" : name,cpu:pct,mb:Double(a.bytes)/1048576))
  }
  prev=next;last=s;clock=now;tasks=list.sorted{$0.cpu>$1.cpu}
  let top=tasks.first, heavy=list.max{$0.mb<$1.mb}
  let leader=top.map{ $0.cpu<1 ? "—" : $0.name+String(format:" %.0f%%",$0.cpu) } ?? "—"
  let hog=heavy.map{$0.name+String(format:" %.0f MB",$0.mb)} ?? "—"
  let date=Date()
  history.removeAll{date.timeIntervalSince($0.date)>300}
  if valid {history.append(Point(date:date,cpu:cpu,ram:ram,pressure:s.pressure,rate:rate,leader:leader,hog:hog))}
  let value=valid ? "\(cpu)%" : "…"
  summary="\(dot(s.pressure))  CPU \(value)     RAM \(ram)%"
  memory="記憶體 \(gb(s.used)) / \(gb(s.ram)) GB     Swap \(gb(s.swap)) GB"
  let mem=s.pressure==4 || s.pressure==2 || rate>5
  if !valid {advice="正在取樣，約 5 秒後更新"}
  else if mem {advice=String(format:"記憶體吃緊 · 換出 %.1f MB/s · 先檢查 ",rate)+String(hog.prefix(40))}
  else if cpu>=80 {advice="CPU 忙碌 · 先檢查 "+String(leader.prefix(35))}
  else {advice="目前未見明顯 CPU 或記憶體瓶頸"}
  streak=valid && (mem || cpu>=90) ? streak+1 : 0
  if streak>=3 && alerts && date.timeIntervalSince(warned)>300 {warned=date;showAlert()}
  updateCenter()
  bar.button?.title=(alerts && streak>=3 ? "⚠︎ " : "")+summary
  bar.button?.toolTip=memory+"\n"+advice
  headline.title=summary;detail.title=memory;diagnosis.title=advice
  if CommandLine.arguments.contains("--check") && valid {
   print(summary,memory,advice,n,leader,hog,separator:" | ");menuNeedsUpdate(menu);print(menu.items.map{$0.title});print("loginEnabled", SMAppService.mainApp.status == .enabled);checkMaintenance();exit(0)
  }
 }
 func showAlert(_ title:String = "持續高負載", _ message:String? = nil){
  guard let screen=bar.button?.window?.screen ?? NSScreen.main else{return}
  let f=screen.visibleFrame
  let panel=NSPanel(contentRect:NSRect(x:f.maxX-396,y:f.maxY-88,width:380,height:72),styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
  panel.level = .floating;panel.ignoresMouseEvents=true;panel.hasShadow=true
  let label=NSTextField(wrappingLabelWithString:"NeoMeter   ·   "+title+"\n"+(message ?? advice))
  label.frame=NSRect(x:14,y:6,width:352,height:56);panel.contentView?.addSubview(label)
  banner?.orderOut(nil);banner=panel;panel.orderFrontRegardless()
  DispatchQueue.main.asyncAfter(deadline:.now()+6){if self.banner === panel {panel.orderOut(nil);self.banner=nil}}
 }
 @discardableResult func item(_ title:String,_ parent:NSMenu,_ action:Selector?=nil)->NSMenuItem {
  let i=parent.addItem(withTitle:title,action:action,keyEquivalent:"");i.target=self;return i
 }
 func sub(_ name:String,_ parent:NSMenu)->NSMenu {
  let m=NSMenu();item(name,parent).submenu=m;return m
 }
 func menuNeedsUpdate(_ m:NSMenu){
  guard m===menu else{return}
  m.removeAllItems()
  headline=item(summary,m);detail=item(memory,m);diagnosis=item(advice,m)
  m.addItem(.separator())
  let hist=sub("最近 5 分鐘 · 每 5 秒一筆",m)
  let fmt=DateFormatter();fmt.dateFormat="HH:mm:ss"
  if history.isEmpty {item("等待下一次取樣",hist)}
  for p in history.reversed(){
   let h=sub("\(fmt.string(from:p.date))   \(dot(p.pressure))  CPU \(p.cpu)%    RAM \(p.ram)%",hist)
   item("CPU 最高   "+p.leader,h);item("記憶體最高   "+p.hog,h);item(String(format:"換出 %.1f MB/s",p.rate),h)
  }
  let byMem=tasks.sorted{$0.mb>$1.mb}
  for (title,arr) in [("CPU 排行",tasks),("記憶體排行",byMem)] {
   let r=sub(title,m);item("單核心 %    記憶體    程序 · PID",r)
   for t in arr.prefix(15){item(t.line,r)}
  }
  let all=sub("所有可讀程序（含背景） · \(tasks.count)",m)
  for start in stride(from:0,to:byMem.count,by:25){
   let end=min(start+25,byMem.count),page=sub("記憶體排名  \(start+1) – \(end)",all)
   for t in byMem[start..<end] {item(t.line,page)}
  }
  let quit=sub("退出使用中的 App",m)
  for app in NSWorkspace.shared.runningApplications.filter({$0.activationPolicy == .regular && !$0.isTerminated && $0.bundleIdentifier != "com.apple.finder"}).sorted(by:{($0.localizedName ?? "")<($1.localizedName ?? "")}) {
   let i=item("退出 "+(app.localizedName ?? "App"),quit,#selector(closeApp(_:)));i.representedObject=app
  }
  item("打開活動監視器",m,#selector(monitor))
  m.addItem(.separator())
  addMaintenance(to: m)
  item("持續高負載提醒",m,#selector(toggle)).state=alerts ? .on : .off
  let login = SMAppService.mainApp.status
  let loginItem = item("登入時自動啟動", m, #selector(toggleLogin))
  loginItem.state = login == .enabled ? .on : .off
  if login == .requiresApproval {
   loginItem.title += "（需系統核准）"
   item("取消登入項目註冊", m, #selector(removeLogin))
  }
  item("色點代表記憶體壓力 · 排行重新展開時更新",m)
  item("結束 NeoMeter",m,#selector(stop))
 }
 func checkMaintenance() {
  guard let c = center, let panel = menu.item(withTitle:"系統維護")?.submenu?.item(withTitle:"ControlCenter")?.submenu else {exit(2)}
  print(c.task.pid, panel.items.map{$0.title})
  precondition(panel.items.contains{$0.representedObject is CenterSample})
  var test = MemoryReminder()
  for i in 0...12 {precondition(test.due(300, at: Double(i*5)) == (i == 12))}
  precondition(!test.due(300, at:65))
  precondition(!test.due(299, at:70))
  precondition(!test.due(310, at:4000))
  for i in 1...12 {precondition(test.due(310, at:4000+Double(i*5)) == (i == 12))}
  precondition(center_start(getpid()) == 0)
  print("Maintenance checks passed")
 }
 @objc func toggleLogin() {
  let service = SMAppService.mainApp
  switch service.status {
  case .enabled: removeLogin()
  case .requiresApproval: SMAppService.openSystemSettingsLoginItems()
  default:
   do {
    try service.register()
    if service.status == .requiresApproval {
     SMAppService.openSystemSettingsLoginItems()
    }
   } catch { loginError(error) }
  }
 }
 @objc func removeLogin() {
  do { try SMAppService.mainApp.unregister() }
  catch { loginError(error) }
 }
 func loginError(_ error: Error) {
  let alert = NSAlert()
  alert.messageText = "無法變更 NeoMeter 登入項目"
  alert.informativeText = error.localizedDescription
  alert.addButton(withTitle: "好")
  alert.addButton(withTitle: "打開登入項目設定")
  NSApp.activate(ignoringOtherApps: true)
  if alert.runModal() == .alertSecondButtonReturn {
   SMAppService.openSystemSettingsLoginItems()
  }
 }
 @objc func closeApp(_ sender:NSMenuItem){if let app=sender.representedObject as? NSRunningApplication,!app.isTerminated {_ = app.terminate()}}
 @objc func monitor(){if let url=NSWorkspace.shared.urlForApplication(withBundleIdentifier:"com.apple.ActivityMonitor"){NSWorkspace.shared.open(url)}}
 @objc func toggle(){UserDefaults.standard.set(alerts,forKey:"mute")}
 @objc func stop(){NSApp.terminate(nil)}
}
