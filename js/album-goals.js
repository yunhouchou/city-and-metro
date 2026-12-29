'use strict';
// 社区版收藏册。地标取自各地图自己的资料，不切换地图，也不要求车站采用固定名称。
(function (CM) {
  const link = (title, places, lines, transfers = 0) => ({ title, places: places.split('|'), lines, transfers });
  const hub = (title, place, lines, flow, share) => ({ title, place, lines, flow, share });
  const catalogue = [
    ['gz', '广州', 'gz', { ...link('珠江飞渡', '广州塔|海珠广场|琶洲会展中心'), river: '珠江' },
      hub('天河之心', '体育西路', 3, 150000, 20)],
    ['fs', '佛山', 'gz', link('岭南窑火', '佛山祖庙|南风古灶|梁园', 2),
      link('功夫之城', '佛山西站|佛山祖庙|世纪莲体育中心|清晖园', 4, 4)],
    ['hz', '杭州', 'hz', link('西湖十景外', '雷峰塔|黄龙体育中心|杭州站', 2),
      hub('东站潮涌', '杭州东站', 3, 85000, 15)],
    ['wh', '武汉', 'wh', link('三镇通途', '黄鹤楼|晴川阁|江汉关大楼', 2),
      link('九省通衢', '汉口站|武昌站|武汉站|武汉大学', 5, 6)],
    ['nj', '南京', 'nj', link('金陵旧梦', '中华门|夫子庙|鸡鸣寺', 2),
      hub('南来北往', '南京南站', 3, 70000, 15)],
    ['cd', '成都', 'cd', link('蓉城慢游', '武侯祠|杜甫草堂|宽窄巷子', 2),
      hub('春熙路口', 'IFS 国际金融中心', 3, 100000, 18)],
    ['hk', '香港', 'hk', link('香江两岸', '中银大厦|香港文化中心|红磡火车站', 2),
      hub('中环脉搏', '国际金融中心二期', 3, 130000, 23)],
    ['tp', '台北', 'tp', link('从艋舺到信义', '龙山寺|中正纪念堂|台北101', 2),
      hub('北车交汇', '台北车站', 3, 95000, 18)],
    ['pa', '巴黎', 'pa', link('塞纳漫步', '埃菲尔铁塔|卢浮宫|巴黎圣母院', 2),
      link('星形放射', '巴黎北站|巴黎里昂站|巴黎蒙帕纳斯站|巴黎圣拉扎尔站', 5, 7)],
    ['sh', '上海', 'sh', link('浦江天际线', '外滩建筑群|东方明珠广播电视塔|上海中心大厦', 2),
      hub('虹桥门户', '虹桥站', 3, 120000, 20)],
    ['bj', '北京', 'bj', link('中轴南北', '钟鼓楼|天安门|天坛祈年殿', 2),
      link('京华四门', '北京站|北京南站|北京西站|北京北站', 6, 8)],
    ['sz', '深圳', 'sz', link('深南大道', '国贸大厦|市民中心|世界之窗', 2),
      hub('福田引擎', '平安金融中心', 3, 110000, 18)],
    ['sg', '新加坡', 'sg', link('狮城夜色', '鱼尾狮|滨海湾金沙|滨海湾花园', 2),
      link('花园城市', '南洋理工大学|新加坡国立大学|滨海艺术中心|星耀樟宜', 4, 5)],
    ['sy', '悉尼', 'sy', link('港湾回响', '悉尼歌剧院|月神公园|中央车站', 2),
      hub('中央快线', '中央车站', 3, 55000, 12)],
    ['mi', '迈阿密', 'mi', link('阳光海岸', '自由塔|迈阿密港邮轮码头|海洋大道装饰艺术旅馆群', 2),
      link('赛场之约', '硬石体育场|马林鱼球场|卡塞亚中心|迈阿密大学', 4, 4)],
    ['tj', '天津', 'tj', link('津门灯影', '天津之眼|天津劝业场|西开教堂', 2),
      link('直达滨海', '天津西站|天津站|滨海站|滨海图书馆', 4, 5)],
    ['qd', '青岛', 'qd', link('红瓦碧海', '栈桥与回澜阁|五月的风|奥帆中心', 2),
      hub('山海门户', '青岛北站', 3, 55000, 12)],
    ['mo', '澳门', 'mz', link('濠江足迹', '大三巴牌坊|妈阁庙|澳门旅游塔', 2),
      link('半岛与路氹', '外港客运码头|议事亭前地|威尼斯人|新濠影汇', 3, 3)],
    ['zh', '珠海', 'mz', link('情侣路上', '珠海渔女|珠海大剧院|拱北口岸', 2),
      link('从拱北到横琴', '圆明新园|珠海站|珠海渔女|长隆海洋王国', 4, 4)],
    ['se', '首尔', 'se', link('古都新颜', '景福宫|东大门设计广场|旧首尔站', 2),
      hub('汉江之南', '韩国贸易中心', 3, 100000, 18)],
    ['su', '苏州', 'su', link('园林之间', '虎丘塔|留园|拙政园', 2),
      link('古城向东', '寒山寺|苏州站|东方之门|苏州奥体中心', 4, 5)],
    ['tk', '东京', 'tk', link('双塔物语', '东京塔|东京站|东京晴空塔', 2),
      hub('丸之内枢纽', '东京站', 3, 160000, 20)],
    ['ld', '伦敦', 'ld', link('泰晤士钟声', '议会大厦与大本钟|圣保罗大教堂|塔桥', 2),
      link('雾都总站', '帕丁顿车站|国王十字车站|利物浦街车站|滑铁卢车站|维多利亚车站', 6, 8)],
    ['ny', '纽约', 'ny', link('曼哈顿印象', '纽约证券交易所|帝国大厦|大都会艺术博物馆', 2),
      hub('中央时刻', '大中央总站', 3, 140000, 18)],
    ['cq', '重庆', 'cq', link('两江灯火', '解放碑|重庆大剧院|重庆市人民大礼堂', 2),
      hub('山城之心', '解放碑', 3, 75000, 14)]
  ];

  function location(map, name) {
    const data = CM.MAPS[map].data;
    const place = data.landmarks.find(l => l.name === name)
      || data.histTasks?.flatMap(t => t.anchors || []).find(p => p.name?.includes(name));
    if (!place) throw Error('未找到收藏册地标 ' + map + ' / ' + name);
    return { x: place.x, y: place.y };
  }
  // 同一座换乘枢纽只配给一个地标。增广路可避免就近先选导致漏算相邻地标。
  function nearby(stop, place) {
    return (stop.members?.length ? stop.members : [stop]).some(p =>
      Math.hypot(p.x - place.x, p.y - place.y) * CM.CFG.CELL_M <= 1000);
  }
  function covered(stops, places) {
    const assigned = new Map();
    function assign(place, seen) {
      for (const stop of stops) {
        if (seen.has(stop) || !nearby(stop, place)) continue;
        seen.add(stop);
        if (!assigned.has(stop) || assign(assigned.get(stop), seen)) {
          assigned.set(stop, place);
          return true;
        }
      }
      return false;
    }
    for (const place of places) assign(place, new Set());
    return assigned.size;
  }
  const count = (label, target, unit = '') => ({ label, target, unit });
  const share = target => count('地铁分担率', target, '%');
  const km = target => count('自建里程', target, 'km');
  const connections = n => [count('同网自建线', n), count('同网换乘站', n)];
  const general = [
    ['first', '第一条地铁', '一条自建线路停靠至少 5 站，并已产生实际乘车客流。', [count('有客流的自建线路站数', 5)], m => [[m.passengerStops]]],
    ['transfer', '换乘成网', '3 条自建线路相互连通，同一线网内有 3 座自建线之间的换乘站。', connections(3), m => m.networks.map(n => [n.lines, n.transfers])],
    ['fifty', '五十公里', '自建运营轨道达到 50 km，共线只计一次。', [km(50)], m => [[m.km]]],
    ['tenth', '一成出行', '自建 20 km，地铁承担全市 10% 的出行。', [km(20), share(10)], m => [[m.km, m.share * 100]]],
    ['million', '百万旅程', '自建运营轨道达到 80 km，全网日均客流达到 100 万人次。', [km(80), count('日均客流', 1000000)], m => [[m.km, m.rides]]],
    ['metro', '地铁之城', '建成 10 条相连的自建线路，同网至少 15 座换乘站，全市地铁分担率达到 25%。',
      [count('同网自建线', 10), count('同网换乘站', 15), share(25)], m => m.networks.map(n => [n.lines, n.transfers, m.share * 100])]
  ].map(([id,title,desc,criteria,values], i) => ({ id, title, desc, criteria, values, tier: ['入门','进阶','精通'][Math.floor(i / 2)] }));

  function cityGoal(id, map, spec, master) {
    const {title, place, places, lines, transfers, river} = spec;
    const base = {id: id + (master ? '-2' : '-1'), title, tier: master ? '精通' : '进阶'};
    if (place) {
      const point = location(map, place);
      return { ...base,
        desc: place + '附近同一枢纽有 ' + lines + ' 条自建线换乘，日均进出与换乘合计 ' + spec.flow / 10000 + ' 万人次，全市地铁分担率达 ' + spec.share + '%。',
        criteria: [count('交汇线路', lines), count('枢纽日均进出与换乘', spec.flow), share(spec.share)],
        values: m => {
          const hubs = m.networks.flatMap(n => n.stops).filter(s => nearby(s, point));
          return (hubs.length ? hubs : [{lines:0,flow:0}]).map(s => [s.lines, s.flow, m.share * 100]);
        }
      };
    }
    const points = places.map(name => location(map, name));
    const coverage = count('同网连通', points.length);
    if (river) return { ...base,
      desc: '至少 3 条自建线跨越珠江，共 3 处独立跨越，连通广州塔、海珠广场与琶洲会展中心。',
      criteria: [count('跨江线路', 3), count('独立跨越', 3), coverage],
      values: m => {
        const cross = m.crossings(river);
        return [[cross.lines, cross.count, Math.max(0, ...m.networks.map(n => covered(n.stops, points)))]];
      }
    };
    return { ...base,
      desc: '用至少 ' + lines + ' 条自建线路组成的同一线网连通' + places.join('、') + (transfers ? '，网内设 ' + transfers + ' 座换乘站' : '') + '。',
      criteria: [coverage, count('同网自建线', lines), ...(transfers ? [count('同网换乘站', transfers)] : [])],
      values: m => m.networks.map(n => [covered(n.stops, points), n.lines, n.transfers])
    };
  }
  const cities = catalogue.map(([id, name, map, a, b]) => ({ id, name, map,
    goals: [cityGoal(id, map, a, false), cityGoal(id, map, b, true)] }));
  CM.AlbumGoals = { cities, general };
})(window.CM);
