'use strict';
// 本版收藏册的原创地标徽章。场景共用 128 × 128 坐标，面值区从 y = 90 开始。
(function (CM) {
  const info = {};
  const frames = [
    'M64 3a61 61 0 1 1 0 122A61 61 0 1 1 64 3Z',
    'M64 3Q100 5 121 32L116 83Q103 111 64 125Q25 111 12 83L7 32Q28 5 64 3Z',
    'M4 71Q4 5 64 5T124 71V86L94 119H34L4 86Z',
    'M40 6H88L122 40V88L88 122H40L6 88V40Z'
  ];
  // 天空、远景、暗部、亮部。逐城以偏冷、偏暖色组交错。
  const palettes = [
    ['#48c5c0','#218491','#144663','#ffb54d'],
    ['#f69a64','#c86246','#673141','#ffe493'],
    ['#72c2e8','#407bb3','#203e70','#ffce63'],
    ['#9dc77a','#569a7a','#1a5658','#ffe597'],
    ['#b2a1e2','#8165ac','#443569','#ffc17f'],
    ['#ef8e93','#ce506e','#602b4f','#ffda7e']
  ];
  const designs = {};
  function city(id, code, en, landmark, landmarkEn, rim, colors) {
    info[id] = Object.freeze({ code, en, landmark, landmarkEn });
    designs[id] = { rim, colors };
  }
  city('gz','CAN','GUANGZHOU','广州塔','Canton Tower',0,0);
  city('fs','FOS','FOSHAN','佛山祖庙','Foshan Ancestral Temple',1,1);
  city('hz','HGH','HANGZHOU','雷峰塔','Leifeng Pagoda',2,3);
  city('wh','WUH','WUHAN','黄鹤楼','Yellow Crane Tower',3,1);
  city('nj','NKG','NANJING','中华门','Zhonghua Gate',1,3);
  city('cd','CTU','CHENGDU','天府熊猫塔','Tianfu Panda Tower',0,5);
  city('hk','HKG','HONG KONG','中银大厦','Bank of China Tower',3,2);
  city('tp','TPE','TAIPEI','台北101','Taipei 101',0,3);
  city('pa','PAR','PARIS','埃菲尔铁塔','Eiffel Tower',0,4);
  city('sh','SHA','SHANGHAI','东方明珠','Oriental Pearl Tower',1,5);
  city('bj','PEK','BEIJING','天坛祈年殿','Hall of Prayer for Good Harvests',0,2);
  city('sz','SZX','SHENZHEN','平安金融中心','Ping An Finance Centre',3,0);
  city('sg','SIN','SINGAPORE','滨海湾金沙','Marina Bay Sands',2,0);
  city('sy','SYD','SYDNEY','悉尼歌剧院','Sydney Opera House',0,2);
  city('mi','MIA','MIAMI','自由塔','Freedom Tower',1,5);
  city('tj','TSN','TIANJIN','天津之眼','Tianjin Eye',0,4);
  city('qd','TAO','QINGDAO','栈桥回澜阁','Huilan Pavilion',2,2);
  city('mo','MFM','MACAU','大三巴牌坊','Ruins of St. Paul’s',1,1);
  city('zh','ZUH','ZHUHAI','珠海渔女','Zhuhai Fisher Girl',0,0);
  city('se','SEL','SEOUL','南山首尔塔','N Seoul Tower',3,4);
  city('su','SZV','SUZHOU','东方之门','Gate of the Orient',2,3);
  city('tk','TYO','TOKYO','东京塔','Tokyo Tower',0,1);
  city('ld','LON','LONDON','大本钟','Big Ben',3,2);
  city('ny','NYC','NEW YORK','自由女神像','Statue of Liberty',1,0);
  city('cq','CKG','CHONGQING','解放碑','Liberation Monument',2,5);

  // 徽章会同时出现在索引、详情和乘车证中，每一枚都使用独立的裁切和渐变引用。
  let serial = 0;
  function draw(id, level = 0) {
    const { rim, colors } = designs[id];
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'album-medal');
    svg.setAttribute('viewBox','0 0 128 128');
    svg.setAttribute('width','100%');
    svg.setAttribute('height','100%');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    const key = 'cm-medal-' + (++serial), frame = frames[rim];
    const [sky, mid, ink, sun] = level ? palettes[colors] : ['#d1d1c9','#adada7','#797e7b','#f4f1e6'];
    const paper = level ? '#fff7de' : '#f0eee6', accent = level ? sun : '#c6c7c0';
    const gold = level === 2, edge = gold ? '#815022' : ink;
    const ring = gold ? ['#fff8b2','#eaa337','#fff2aa','#be7120'] :
      level ? [paper,sky,paper,mid] : ['#fbfbf1','#b0b0aa','#edece5','#9a9d97'];
    let body = '';
    function path(d, fill = paper, stroke = ink, w = 1.8) {
      body += '<path d="' + d + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + w + '"/>';
    }
    function line(d, stroke = ink, w = 1.8) { path(d, 'none', stroke, w); }
    function disk(x,y,r,fill = paper,stroke = ink,w = 1.8) {
      body += '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + w + '"/>';
    }
    function beam(x,y,r,h,fill = paper) {
      path('M' + (x-r) + ' ' + y + 'h' + (2*r) + 'v' + h + 'h-' + (2*r) + 'Z', fill);
    }
    // 每级屋檐各自绘制屋面、斗拱与柱，不依赖外部图片或字体图标。
    function eave(x,y,r,h) {
      const l = x-r, b = y+h, t = x+r;
      path('M'+x+' '+y+'Q'+(x+r*.7)+' '+(b+1)+' '+t+' '+(b-3)+'L'+(t-4)+' '+(b+2)+'H'+(l+4)+'L'+l+' '+(b-3)+'Q'+(x-r*.7)+' '+(b+1)+' '+x+' '+y+'Z',accent);
      line('M'+(l+6)+' '+(b+2)+'H'+(t-6),ink,2.4);
    }
    function pagoda(rows) {
      line('M64 15V31',ink,2.6);
      disk(64,20,2.3,accent);
      for (const [y,r,h] of rows) {
        beam(64,y+h,r-8,12);
        line('M55 '+(y+h)+'v12m9 -12v12m9 -12v12',ink,2.8);
        eave(64,y,r,h);
      }
    }

    const sx = ['fs','cd','tp','ny','zh','ld','tj','hk','mi'].includes(id) ? 92 : 36;
    disk(sx,42,16,sun,'none');
    line('M9 34H41M17 39H30M12 48H49M86 29H107M82 34H118M96 48H124M87 52H119',paper,1);
    // 沿海城市给海面和倒影留出位置。
    const shore = ['sy','zh','sg','qd','sh','tj'].includes(id);
    path('M0 81V63H16V55H24V69H29V64H35V54H43V75H56V63H74V72H83V57H93V66H100V59H105V50H114V64H128V96H0Z',mid,'none');
    if (shore) {
      path('M0 76H128V92H0Z',sky,'none');
      line('M10 80H30M92 80H122M14 85H45M80 86H113M38 81H68',paper,1.6);
    }

    switch (id) {
      case 'gz':
        // 两组反向穿过窄腰的网格。
        line('M67 11V31M63 16V31',ink,2.3);
        path('M45 31Q68 54 39 90H89Q60 54 83 31Z');
        line('M48 33Q66 54 78 90M57 33Q65 60 66 90M71 33Q63 60 60 90M80 33Q62 54 49 90',ink,1.6);
        line('M53 47H75M54 55H74M51 67H77M46 80H82',ink,1.6);
        path('M44 31Q65 23 84 30L80 35Q62 32 48 36Z',accent);
        break;
      case 'fs':
        path('M28 90V57H100V90Z',paper);
        path('M26 54L31 34L43 40L54 33L64 25L75 35L85 39L98 33L103 55Z',accent);
        line('M33 51L38 44L48 48L64 38L80 48L91 43L97 51',ink,2.5);
        for (const x of [36,92]) {
          beam(x,58,4,32,accent);
          eave(x,47,19,12);
        }
        beam(64,56,19,35);
        path('M56 90V72Q64 65 72 72V90Z',ink);
        line('M50 52V90M78 52V90',ink,3.8);
        eave(64,39,33,16);
        beam(64,58,10,6,accent);
        break;
      case 'hz':
        pagoda([[22,21,10],[34,23,9],[45,25,9],[56,27,9],[67,29,9]]);
        beam(64,86,25,5,accent);
        break;
      case 'wh':
        pagoda([[20,24,11],[34,21,8],[45,24,9],[57,27,9],[68,33,10]]);
        line('M34 89H94M49 85H79',ink,2.6);
        path('M25 42q6 -2 9 2q-1 -5 5 -10M88 28q4 -3 8 1q2 -5 7 -5','none');
        break;
      case 'nj':
        beam(64,39,22,25);
        line('M50 39V61M58 39V61M70 39V61M78 39V61',ink,3.2);
        eave(64,22,31,16);
        eave(64,39,34,11);
        path('M18 90L26 58H36V63H43V58H53V63H60V58H68V63H75V58H85V63H92V58H102L110 90Z',paper);
        line('M23 70H105M32 77H42M91 80H102M37 85H49');
        path('M55 90V81a9 9 0 0 1 18 0V90Z',ink);
        break;
      case 'cd':
        line('M64 11V54',ink,2.8);
        line('M64 14V28',accent,1.5);
        path('M59 50H69L76 90H52Z');
        line('M64 50V90M55 70L71 83L69 70L57 83');
        path('M45 43L51 36L59 32H69L77 36L83 43L73 53H55Z',accent);
        beam(64,40,19,6);
        line('M51 43H77M59 26H69',ink,2.4);
        break;
      case 'hk':
        line('M48 13V34M56 14V35M77 28V55',ink,2);
        path('M42 90V23L62 30L84 47V66L96 78V90Z');
        path('M62 30L84 47V66L62 49ZM42 65L62 84V90H42Z',accent);
        line('M42 25L84 66L62 85L42 65L77 42M62 30V90M84 65V90M62 49L90 76L76 90',ink,2.7);
        break;
      case 'tp':
        line('M64 11V31',ink,2.3);
        beam(64,22,6,10,accent);
        beam(64,74,16,16);
        for (let i=0; i<8; i++) {
          const w = 13 + i;
          path('M'+(64-w)+' '+(27+i*6.5)+'h'+2*w+'l-3 7h-'+(2*w-6)+'Z',i%2 ? paper : accent);
        }
        line('M64 32V74',mid,2.3);
        disk(64,80,5,accent);
        break;
      case 'pa':
        line('M64 12V27',ink,2.6);
        path('M31 91Q57 69 61 22H67Q71 69 97 91H83C78 68 50 68 45 91Z');
        line('M59 41L69 51L53 64M69 41L59 51L75 64M43 79L54 71M85 79L74 71M48 72L55 76M80 72L73 76');
        path('M58 23H70L68 19H60Z',accent);
        beam(64,49,12,4,accent);
        beam(64,65,21,5,accent);
        break;
      case 'sh':
        line('M64 11V78',ink,3.3);
        line('M64 13V37',paper,1);
        path('M57 43H71V65L86 90H78L68 76V90H60V76L50 90H42L57 65Z');
        line('M64 43V65');
        for (const [y,r] of [[25,4],[42,10],[68,16]]) {
          disk(64,y,r,accent);
          line('M'+(64-r)+' '+y+'h'+(2*r),ink,2.5);
          disk(64-r*.32,y-r*.48,r*.2,paper,'none');
        }
        beam(64,87,28,4);
        break;
      case 'bj':
        disk(64,19,4,accent);
        for (let i=0; i<3; i++) {
          const w = 22+6*i, y = 22+14*i;
          beam(64,y+11,w-9,i===2?20:9);
          path('M'+(64-w)+' '+(y+12)+'q'+w+' -5 '+w+' -12q0 7 '+w+' 12q-5 5 -'+w+' 5t-'+w+' -5Z',i===1 ? sky : mid);
          line('M'+(64-w+4)+' '+(y+11)+'h'+(2*w-8),accent,2.4);
        }
        line('M43 65V83M52 67V83M64 67V83M76 67V83M85 65V83',ink,3.8);
        beam(64,81,29,5);
        beam(64,86,37,5,accent);
        break;
      case 'sz':
        path('M41 90L47 45L53 25L64 14L75 25L81 45L87 90Z');
        path('M64 14L75 25L81 45L87 90H71L70 43Z',accent);
        line('M64 14V90M53 25L50 90M58 25L57 90M75 26L78 90M48 42H80M46 60H83M44 78H85',ink,2);
        break;
      case 'sg':
        for (const x of [37,62,87]) {
          body += '<g transform="translate('+x+' 0)">';
          path('M-8 43H8Q9 62 14 80H-8Z');
          line('M-3 46V78M3 47Q5 68 9 78M-7 54H8M-7 63H10M-7 72H11',ink,1.4);
          body += '</g>';
        }
        path('M19 39Q65 34 109 30L101 41L32 46Q21 46 19 39Z',accent);
        line('M38 35V29M83 31V25M74 32V28M50 34V30',ink,2.4);
        line('M26 81H105',ink,3.8);
        break;
      case 'sy':
        path('M30 74Q28 54 18 46Q46 46 62 74Z');
        path('M52 73Q48 53 34 26Q71 33 81 74Z');
        path('M52 74Q54 41 92 33Q80 49 81 74Z',paper);
        path('M68 74Q74 53 108 53L94 74Z',accent);
        path('M30 74Q32 61 46 57Q45 61 54 74ZM54 74L71 51Q65 61 68 74ZM68 74Q79 70 95 59L89 74Z',mid);
        path('M17 81L23 73H103L110 81Z',paper);
        break;
      case 'mi':
        path('M28 90L32 69H46V59H51V37L55 33V29L64 17L73 29V33L77 37V59H82V69H96L100 90Z');
        path('M54 31Q56 19 64 18Q72 19 74 31Z',accent);
        line('M64 13V19M51 34H77M52 53H76M46 64H82M32 73H96M37 78V87M43 78V87M85 78V87M91 78V87');
        disk(64,43,6,accent);
        line('M64 39V43L67 45M52 68V90M76 68V90',ink,2.8);
        path('M58 90V75a6 6 0 0 1 12 0V90Z',ink);
        break;
      case 'tj':
        disk(64,51,32,'none',ink,4);
        disk(64,51,32,'none',paper,1.2);
        for (let i=0; i<16; i++) {
          body += '<g transform="rotate('+(i*22.5)+' 64 51)">';
          line('M64 51V19',ink,1.2);
          disk(64,17,2.7,paper,ink,1);
          body += '</g>';
        }
        line('M42 84L64 51L86 84',ink,7);
        line('M42 84L64 51L86 84',accent,3.3);
        disk(64,51,5,accent);
        beam(64,79,45,5);
        break;
      case 'qd':
        beam(64,43,19,32);
        line('M53 51V75M63 51V75M75 51V75',ink,3);
        eave(64,25,29,17);
        eave(64,44,32,14);
        line('M64 18V29M22 73H105M27 67V78M36 67V78M93 67V78M102 67V78',ink,2.6);
        path('M37 74H91L96 82H32Z',accent);
        beam(64,65,6,9,ink);
        break;
      case 'mo':
        path('M28 90V52H33L42 39H47V33L64 19L81 33V39H86L95 52H100V90Z');
        line('M27 67H101M27 53H101M39 39H89M64 13V22M59 16H69',ink,2.8);
        disk(64,31,4,accent);
        for (const x of [40,51,64,77,88]) {
          beam(x,57,2,6,mid);
          if(x>40 && x<88) disk(x,46,2.6,mid);
        }
        for (const x of [42,64,86]) {
          path('M'+(x-5)+' 90V78a5 5 0 0 1 10 0V90Z',ink);
          line('M'+(x-9)+' 71V90m18 0V71');
        }
        break;
      case 'zh':
        path('M25 90L43 77L60 79L75 74L98 90Z',mid);
        path('M49 81L55 58L51 48L42 39L52 22L56 25L50 37L61 43L68 42L76 35L58 24L61 20L83 32L84 38L72 51L76 64L69 81Z');
        disk(57,18,6,accent);
        disk(62,36,6);
        path('M55 34Q59 23 68 32L71 41L63 37L62 32Z',ink);
        line('M57 45Q63 49 72 44M55 58L73 53M58 81Q66 67 62 59M68 61L67 70');
        path('M74 55Q83 56 83 63Q78 69 75 63Z',accent);
        break;
      case 'se':
        path('M7 95Q25 84 47 79Q69 69 83 80L121 90Z',ink);
        line('M64 12V44',ink,3.5);
        line('M60 18H68M60 25H68',accent,2);
        path('M60 46L57 79H71L68 46Z');
        path('M49 38L54 33H74L79 38V45L70 50H58L49 45Z',accent);
        beam(64,37,16,6);
        line('M55 40H73M57 55H71M57 60H71M42 78L48 71L51 77',ink,2.2);
        break;
      case 'su':
        path('M29 90V46Q30 20 64 19Q98 20 99 46V90H77V60Q75 46 64 45Q53 46 51 60V90Z');
        path('M30 49Q32 26 64 24Q96 26 98 49Q87 33 64 33Q41 33 30 49Z',accent);
        line('M35 90V53Q36 39 61 38H67Q92 39 93 53V90M43 90V57Q44 48 52 43M85 90V57Q84 48 76 43M29 66H51M77 66H99M29 78H51M77 78H99');
        break;
      case 'tk':
        line('M64 11V30',ink,3);
        path('M31 90Q55 67 60 26H68Q73 67 97 90H84C70 66 58 66 44 90Z',accent);
        line('M57 41L74 57M71 41L54 57M49 68L64 55L79 68M43 80L60 65M85 80L68 65M45 73L52 77M83 73L76 77');
        beam(64,29,7,5);
        beam(64,50,13,7);
        beam(64,62,19,4);
        line('M60 23H68M59 36H69M56 46H72',paper,2.5);
        break;
      case 'ld':
        path('M46 90V43L51 37V31L64 13L77 31V37L82 43V90Z');
        path('M51 32L64 13L77 32Z',mid);
        beam(64,43,19,25,accent);
        disk(64,55,10);
        line('M64 49V55L70 58M51 34V23M77 34V23M52 38H76M52 73V90M60 73V90M68 73V90M76 73V90',ink,2.5);
        line('M41 90H87',ink,5);
        break;
      case 'ny':
        path('M45 84L52 52L38 32L40 23H45L47 32L60 42L73 44L85 59L78 69L83 84Z');
        path('M34 22Q29 15 43 12Q40 15 46 17L44 24Z',accent);
        line('M35 24H46M61 42Q48 57 52 72M73 44L54 73M54 84L68 66V83M76 74V83',ink,2.4);
        path('M58 37L49 28L56 29L54 21L61 26L64 15L67 26L74 21L72 29L80 28L70 37Z',accent);
        disk(64,36,6);
        path('M68 55L84 48L91 61L75 68Z',accent);
        beam(64,84,24,7);
        break;
      case 'cq':
        path('M40 90L45 80H49V47L53 42V32L60 26L64 19L68 26L75 32V42L79 47V80H83L88 90Z');
        beam(64,43,16,5,accent);
        disk(64,36,6);
        line('M64 32V36L61 38M53 53V75M75 53V75M58 52V77M70 52V77M47 80H81M64 12V21M54 28H74',ink,2.3);
        line('M64 55V73',accent,4);
        break;
    }

    // 列车票面式编号与金色精通星。
    path('M0 90H128V128H0Z',ink,'none');
    line('M13 90H115',gold ? '#ffdb76' : paper,2.6);
    for (const x of [34,94]) {
      if (gold) path('M'+x+' 97l1.5 3.2 3.5 .5 -2.6 2.5 .7 3.5 -3.1 -1.6 -3.1 1.6 .7 -3.5 -2.6 -2.5 3.5 -.5Z','#ffe284','none');
      else disk(x,102,2.1,accent,'none');
    }
    body += '<text x="64" y="107" text-anchor="middle" fill="'+(gold ? '#ffeb9e' : paper)+'" font-family="Arial, sans-serif" font-size="15" font-weight="900" letter-spacing="1.5">'+info[id].code+'</text>';
    const stops = ring.map((c,i) => '<stop offset="'+[0,.43,.64,1][i]+'" stop-color="'+c+'"/>').join('');
    svg.innerHTML = '<defs><linearGradient id="'+key+'-metal" x2=".28" y2="1">'+stops+'</linearGradient>'+
      '<clipPath id="'+key+'-clip"><path d="'+frame+'" transform="translate(6.4 6.4) scale(.9)"/></clipPath></defs>'+
      '<path d="'+frame+'" stroke="'+edge+'" stroke-width="2.4" fill="url(#'+key+'-metal)"/>'+
      '<path d="'+frame+'" fill="'+sky+'" stroke="'+edge+'" stroke-width="2" transform="translate(6.4 6.4) scale(.9)"/>'+
      '<g clip-path="url(#'+key+'-clip)" stroke-linejoin="round" stroke-linecap="round">'+body+'</g>';
    return svg;
  }
  CM.AlbumMedals = Object.freeze({ draw, info: Object.freeze(info) });
})(window.CM);
