Page({
  data: {
    title: 'Second Tab',
    desc: '切换离开再返回，计数会保留。',
    count: 0
  },

  onIncrement() {
    this.setData({ count: this.data.count + 1 });
  }
});
