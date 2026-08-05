console.log('[mini] app-service.js loaded');
const TapSummary = Component({
  properties: {
    title: String,
    count: Number
  },
  render(data, properties) {
    return h('view', { class: 'tap-summary' },
      h('text', { class: 'tap-summary-label' }, properties.title),
      h('text', { class: 'tap-summary-count' }, String(properties.count))
    );
  }
});

Page({
  data: {
    title: 'Hello Mini Framework',
    showList: true,
    tapCount: 0,
    lastTappedId: '',
    lastTappedIndex: '',
    eventLog: '等待操作',
    list: [
      { id: 1, name: 'Phase 1: Bridge & Dual Thread' },
      { id: 2, name: 'Phase 2: VNode & Components' },
      { id: 3, name: 'Phase 3: DSL Compiler' },
      { id: 4, name: 'Phase 4: Native Renderer' },
      { id: 5, name: 'Phase 5: Platform APIs' }
    ]
  },

  onItemTap(event) {
    const data = this.data;
    const next = data.tapCount + 1;
    const id = event && event.dataset ? event.dataset.id : '';
    const index = event && event.dataset ? event.dataset.index : '';
    this.setData({
      tapCount: next,
      title: 'Tapped item #' + id + ' (index ' + index + ')',
      lastTappedId: id,
      lastTappedIndex: index
    });

    // 跨页可观测状态：供 second 页 onLoad 读取
    globalThis.__miniLastTap__ = {
      id: id,
      index: index,
      tapCount: next,
      title: 'Tapped item #' + id + ' (index ' + index + ')'
    };

    console.log('[index] item tapped id=' + id + ' index=' + index);
  },

  onAddItem() {
    const data = this.data;
    const newId = data.list.length + 1;
    const nextList = data.list.concat([{ id: newId, name: 'New Item #' + newId }]);
    this.setData({ list: nextList });
  },

  onBubbleParentTap() {
    this.setData({ eventLog: this.data.eventLog + ' -> parent' });
  },

  onBubbleChildTap() {
    this.setData({ eventLog: 'child' });
  },

  onCatchParentTap() {
    this.setData({ eventLog: this.data.eventLog + ' -> parent (unexpected)' });
  },

  onCatchChildTap() {
    this.setData({ eventLog: 'catch child' });
  },

  onLongTap() {
    this.setData({ eventLog: 'longtap' });
  },

  onShowToast() {
    mini.ui.showToast({ title: 'Mini UI API ready' }).catch(() => {
      this.setData({ eventLog: 'toast failed' });
    });
  },

  onShowLoading() {
    mini.ui.showLoading({ title: 'Loading from V8' }).catch(() => {
      this.setData({ eventLog: 'loading failed' });
    });
  },

  onHideLoading() {
    mini.ui.hideLoading().catch(() => {
      this.setData({ eventLog: 'hide loading failed' });
    });
  },

  onShowSystemInfo() {
    mini.device.getSystemInfo().then((info) => {
      this.setData({ eventLog: info.system + ' / API ' + info.apiLevel });
    }).catch(() => {
      this.setData({ eventLog: 'system info failed' });
    });
  },

  onShowScreenInfo() {
    mini.device.getScreenInfo().then((info) => {
      this.setData({ eventLog: info.width + ' x ' + info.height + ' @' + info.pixelRatio });
    }).catch(() => {
      this.setData({ eventLog: 'screen info failed' });
    });
  },

  onShowNetworkStatus() {
    mini.network.getStatus().then((status) => {
      this.setData({ eventLog: status.networkType + ' / ' + (status.isConnected ? 'online' : 'offline') });
    }).catch(() => {
      this.setData({ eventLog: 'network status failed' });
    });
  },

  onJumpPage() {
    mini.router.navigateTo({ url: 'pages/detail?from=index' }).catch(() => {
      this.setData({ eventLog: 'navigation failed' });
    });
  }
});
