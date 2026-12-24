const ms = 86_400_000
const monday = (day:number) => day - ((day + 3) % 7 + 7) % 7

// Timeline coordinates are UTC days and the right edge is exclusive.
// The Thursday in a week always belongs to its ISO week-year.
export function weekAt(day:number, start:number, end:number) {
  if (![day,start,end].every(Number.isFinite) || start>=end || day<start || day>=end) return null
  const first=monday(day)
  const year=new Date((first+3)*ms).getUTCFullYear()
  const jan4=new Date(0)
  jan4.setUTCFullYear(year,0,4)
  const number=1+(first-monday(jan4.getTime()/ms))/7
  return {start:Math.max(first,start),end:Math.min(first+7,end),year,label:'W'+String(number).padStart(2,'0')}
}

export function weekBands(start:number, end:number) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end<=start) return []
  const first = monday(start)
  // Match the chart's bounded column budget even for decades of history.
  const step = 7*Math.ceil((end-first)/(7*84))
  const bands = []
  for(let day=first;day<end;day+=step) {
    const week=weekAt(Math.max(day,start),start,end)!
    bands.push({...week,end:Math.min(day+step,end),grouped:step>7})
  }
  return bands
}

export function scrollForWeek(start:number, end:number, totalDays:number, axisWidth:number, viewport:number){
  const center=(start+end)/2*axisWidth/totalDays
  return Math.max(0,Math.min(axisWidth-viewport,center-viewport/2))
}

// These bounds belong to the four-digit date input, independent of any plan.
const earliest = Date.parse('0001-01-01T00:00:00Z')/ms
const latest = Date.parse('9999-12-31T00:00:00Z')/ms
export const clampDay = (day:number) => Math.min(latest,Math.max(earliest,Math.floor(day)))
export const calendarWeek = (day:number) => weekAt(day,earliest,latest+1)

export function localToday(now=new Date()){
  return Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/ms
}

// Keep a constant number of ticks on either side of the viewport. Align
// compressed ticks to the original plan even after moving back across it.
export function dateWindow(center:number,stride:number,origin:number){
  const step=Number.isSafeInteger(stride)&&stride>0 ? stride : 1
  const base=Number.isFinite(origin)?origin:0
  const middle=base+Math.floor((clampDay(center)-base)/step)*step
  const start=Math.max(earliest,Math.min(latest+1-168*step,middle-84*step))
  const columns=Array.from({length:168},(_,i)=>start+i*step)
  return {start,end:start+columns.length*step,columns,stride:step}
}
