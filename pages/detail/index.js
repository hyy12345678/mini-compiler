Page({
  data: {
    fromIndexTitle: 'No item selected',
    fromIndexTapCount: 0
  },

  onLoad() {
    const lastTap = globalThis.__miniLastTap__;
    if (lastTap) {
      this.setData({
        fromIndexTitle: lastTap.title,
        fromIndexTapCount: lastTap.tapCount
      });
    }
  },

  onBack() {
    mini.router.navigateBack({ delta: 1 });
  }
});
