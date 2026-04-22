Page({
  data: {
    title: 'Second Page',
    desc: '你已跳转到第二个页面！',
    fromIndexTitle: '（暂无点击记录）',
    fromIndexTapCount: 0
  },

  onLoad() {
    const lastTap = globalThis.__miniLastTap__;
    if (lastTap) {
      this.setData({
        fromIndexTitle: lastTap.title,
        fromIndexTapCount: lastTap.tapCount
      });
      console.log('[second] restore last tap', JSON.stringify(lastTap));
    } else {
      console.log('[second] no last tap found');
    }
  },

  onBack() {
    if (typeof mini !== 'undefined' && mini.callAPI) {
      mini.callAPI('navigation', 'navigateTo', { page: 'app/pages/index.js' });
    }
  }
});
