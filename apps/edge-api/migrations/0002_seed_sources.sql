-- 数据源注册种子。endpoint_url 为 Phase 2 实测后可能调整的“首选端点”，健康状态由爬虫回写。
-- INSERT OR IGNORE：重复执行迁移或后续手工调整不会被覆盖。
INSERT OR IGNORE INTO sources (id, name, kind, homepage_url, endpoint_url) VALUES
  ('thepaper',   '澎湃新闻',     'ranking', 'https://www.thepaper.cn',    'https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar'),
  ('baidu',      '百度热搜',     'ranking', 'https://top.baidu.com',      'https://top.baidu.com/api/board?platform=wise&tab=realtime'),
  ('weibo',      '微博热搜',     'ranking', 'https://s.weibo.com/top/summary', 'https://weibo.com/ajax/side/hotSearch'),
  ('zhihu',      '知乎热榜',     'ranking', 'https://www.zhihu.com/hot',  'https://www.zhihu.com/api/v3/feed/topstory/hot-lists/total'),
  ('kr36',       '36氪',         'feed',    'https://36kr.com',           'https://36kr.com/feed'),
  ('ithome',     'IT之家',       'feed',    'https://www.ithome.com',     'https://www.ithome.com/rss/'),
  ('chinanews',  '中新网',       'feed',    'https://www.chinanews.com.cn', 'https://www.chinanews.com.cn/rss/scroll-news.xml'),
  ('bbc',        'BBC News',     'feed',    'https://www.bbc.com/news',   'https://feeds.bbci.co.uk/news/rss.xml'),
  ('hackernews', 'Hacker News',  'ranking', 'https://news.ycombinator.com', 'https://hacker-news.firebaseio.com/v0/topstories.json');
