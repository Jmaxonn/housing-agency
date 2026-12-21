// Небольшие контурные иллюстрации для счётчиков недвижимости.
export function Architecture({ type }: { type: string }) {
  const windows = (x: number, y: number, cols: number, rows: number) =>
    Array.from({ length: cols * rows }, (_, i) =>
      <rect key={i} x={x + (i % cols) * 9} y={y + Math.floor(i / cols) * 10} width="4" height="5" />);
  return <svg className="building" viewBox="0 0 106 86" fill="none" stroke="currentColor"
    strokeWidth="1.55" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <circle cx="61" cy="50" r="36" stroke="none" fill="currentColor" opacity=".095"/>
    {type === 'total' && <>
      <path d="M12 75h89M22 75V37l23-7v45M45 75V16l29-7v66M74 75V34l18 6v35" fill="var(--wash)"/>
      {windows(28, 42, 2, 3)}{windows(53, 22, 2, 4)}{windows(80, 46, 1, 3)}
      <path d="M53 75V63h12v12M59 63v12M51 17l17-4M16 74v-9m-3 2c-6-4 0-17 3-17s10 14 2 17"/>
    </>}
    {type === 'apartment' && <>
      <path d="M12 75h88M35 75V17h42v58M31 17v-6h50v6zM26 75V29h9m42 0h9v46" fill="var(--wash)"/>
      {[23, 38, 53].map(y => <g key={y}><path d={`M40 ${y}h10v8H40z m21 0h10v8H61z`}/>
        <path d={`M38 ${y+8}h14m7 0h14M55 ${y-1}v9`}/></g>)}
      <path d="M50 75v-9h12v9m-6-9v9M42 11V6h9v5M17 75v-8m-1 0c-9 0-1-20 1-20s9 20 0 20M92 75V56"/>
    </>}
    {type === 'house' && <>
      <path d="M9 75h91M22 75V46L48 21l25 24v30M73 46h16v29" fill="var(--wash)"/>
      <path d="m15 46 33-32 31 32H68L48 25 26 46zM48 14h23l22 32H79M64 14V7h8v9M32 75V54h12v21M52 53h13v13H52zM58 53v13m-6-6h13M42 41h11v7H42zM13 75v-9m0 1c-10-2-2-17 0-17s10 15 0 17"/>
    </>}
    {type === 'room' && <>
      <path d="M10 75h89M25 51V14h61v61M53 22h25v28H53zM65 22v28M53 36h25M33 22h12v15H33z"/>
      <path d="M21 71V56a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v5H22m27 0h16c5 0 6 4 6 10H19V59c0-4-7-4-7 0v12h7m3 0v4m45-4v4" fill="var(--wash)"/>
      <path d="M75 75V62h16v13M83 62v-9m-6 2 3-8h6l3 8zM27 50V40m-7 0 3-11h7l3 11z"/>
    </>}
  </svg>;
}

export function Skyline() {
  return <svg className="skyline" viewBox="0 0 250 156" fill="none" stroke="currentColor"
    strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <circle cx="156" cy="66" r="46" fill="currentColor" opacity=".12" stroke="none"/>
    <path d="M0 130V75h24v30h10V51h20V38h13v45m114 12V45h26v48m8-24V22h29v101M0 147h250M202 81h22v66M0 123h14v24M172 75V57h-15V33h-22v33" opacity=".55"/>
    <path d="M18 146V98l32-26 30 26v48M13 101l37-31 34 29M56 75h27l21 24H80M35 146v-28h14v28m6-36h13v13H55zM41 94h13v12H41zM87 146V45l41-15v116m0-104 32 10v37M96 48l23-8M115 146v-17H99v17"/>
    {[55,72,89,106].map(y => <path key={y} d={`M96 ${y}h6v9h-6z m15 0h6v9h-6z m25 0h6v9h-6z`}/>)}
    <path d="M148 146v-44l29-27 30 27v44m-65-43 35-33 36 33M169 146v-22h15v22m-23-40h10v10h-10zm21 0h10v10h-10zm44 39v-28m0 12c-16 0-8-35-1-35s18 35 1 35m-218 4c-9 0-6-27 0-27s13 27 0 27M8 116v30M42 32h11m-9-5h18m108-10 5 3 6-3m-17-7 4 2 4-2"/>
  </svg>;
}
