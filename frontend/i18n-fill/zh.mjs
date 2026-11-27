// Chinese (zh) plural `_other` forms — zh grammar has no plural categories,
// so only the `_other` fallback exists for each base.
export default {
  'settings.sync.collectionReviewBody': {
    other: '{{count}} 个已保留的收藏创建操作可能已经成功。丢弃前请先检查你的收藏。其他失败的操作仍可重试。',
  },
  'settings.sync.collectionReviewOnlyBody': {
    other: '{{count}} 个已保留的收藏创建操作可能已经成功。丢弃前请先检查你的收藏。',
  },
  'settings.sync.reviewBody': {
    other: '{{count}} 个已保留的心愿单或收藏写入操作可能已经成功。丢弃前请先检查你的心愿单和收藏。其他失败的操作仍可重试。',
  },
  'settings.sync.reviewOnlyBody': {
    other: '{{count}} 个已保留的心愿单或收藏写入操作可能已经成功。丢弃前请先检查你的心愿单和收藏。',
  },
  'settings.sync.collectionDiscardConfirmBody': {
    other: '这将永久丢弃 {{count}} 个操作。请先检查你的收藏；其中已保留的收藏创建操作可能已经成功。此操作无法撤销。',
  },
  'settings.sync.reviewDiscardConfirmBody': {
    other: '这将永久丢弃 {{count}} 个操作。请先检查你的心愿单和收藏；其中已保留的写入操作可能已经成功。此操作无法撤销。',
  },
  'settings.security.sessions.otherCount': {
    other: '其他 {{count}} 个会话',
  },
  'settings.security.sessions.revokedCount': {
    other: '已撤销 {{count}} 个会话',
  },
  'settings.security.passkeys.count': {
    other: '已注册 {{count}} 个通行密钥',
  },
  'listing.detail.buying.dispatchDays': {
    other: '{{days}} 个工作日内',
  },
  'listing.qa.viewAll': {
    other: '查看全部 {{count}} 个问题',
  },
  'commerce.auction.dock.live.bidsSoFar': {
    other: '目前 {{count}} 次出价',
  },
  'commerce.auction.presentation.msg.soldWithBidsAwaiting': {
    other: '以 {{count}} 次出价售出 · 等待付款',
  },
  'commerce.auction.presentation.a11y.bids': {
    other: '，{{count}} 次出价',
  },
  'commerce.bag.sellerItems': {
    other: '{{seller}} 的 {{count}} 件商品',
  },
  'commerce.bag.subtotal': {
    other: '小计（{{count}} 件商品）',
  },
  'commerce.bag.addMore': {
    other: '再加购 {{count}} 件商品，立享 {{pct}}% 折扣',
  },
  'commerce.preBidSheet.context.preBidWord': {
    other: '预出价',
  },
  'orders.returnCase.account.special.attachmentsRemoved.acted': {
    other: '移除了此退货的 {{count}} 个附件',
  },
  'orders.returnCase.account.special.attachmentsRemoved.unnamed': {
    other: '此退货的 {{count}} 个附件已被移除',
  },
  'orders.returnCase.evidenceShortfall.unit': {
    other: '张照片',
  },
  'orders.returnCase.evidenceShortfall.aux': {
    other: '已附加',
  },
  'galleria.desk.composer.meta.words': {
    other: '{{count}} 个字',
  },
  'galleria.desk.composer.meta.readSuffix': {
    other: ' · 约需 {{count}} 分钟阅读',
  },
  'galleria.desk.list.counts.drafts': {
    other: '{{count}} 个草稿',
  },
  'galleria.desk.list.counts.published': {
    other: '{{count}} 条动态',
  },
  'coOwn.chart.age.days': {
    other: '{{count}} 天前',
  },
  'coOwn.chart.age.hours': {
    other: '{{count}} 小时前',
  },
  'coOwn.chart.age.minutes': {
    other: '{{count}} 分钟前',
  },
  'coOwn.chart.summary.template': {
    other: '{{currency}} {{range}} 图表：{{count}} 根K线，开盘 {{opened}}，最高 {{high}}，最低 {{low}}，最新收盘 {{close}}，{{change}}，成交量 {{volume}}{{age}}。',
  },
  'coOwn.detail.identity.units': {
    other: '{{formatted}} 份',
  },
  'coOwn.detail.related.unitsLeft': {
    other: '剩余 {{count}} 份',
  },
  'coOwn.ownership.unitsLabel': {
    other: '{{formatted}} 份',
  },
  'coOwn.diligence.ownership.holders': {
    other: '{{count}} 位持有人',
  },
  'coOwn.diligence.costs.settlementHours': {
    other: '约 {{count}} 小时',
  },
  'coOwn.distributions.aggregate.paymentsLine': {
    other: '{{count}} 笔付款 · 最近 {{date}}',
  },
  'coOwn.distributions.summary.settledCount': {
    other: '{{count}} 笔已结算分红',
  },
  'coOwn.corporateAction.deadline.closesIn': {
    other: '{{date}} · {{count}} 天后截止',
  },
  'creator.composer.history.addFrames': {
    other: '添加 {{count}} 帧',
  },
  'creator.composer.history.uploadsResumed': {
    other: '已恢复 {{count}} 个上传',
  },
  'creator.mediaBrowser.nextCount': {
    other: '下一步（{{count}}）',
  },
  'creator.mediaBrowser.nextA11y': {
    other: '下一步，已选 {{count}} 项',
  },
  'creator.mediaBrowser.albumA11y': {
    other: '{{title}} 相册，{{count}} 项',
  },
  'creator.mediaBrowser.albumCount': {
    other: '{{count}} 项',
  },
  'poster.activity.viewedFramesA11y': {
    other: '{{user}} 查看了 {{count}} 帧',
  },
  'promotions.shopBoost.status.line': {
    other: '已加推 {{formatted}} 个在售商品 · 每个 {{price}}/天 · 合计最高 {{total}}/天',
  },
  'promotions.shopBoost.spend.impressions': {
    other: '{{formatted}} 次展示',
  },
  'promotions.shopBoost.spend.taps': {
    other: '{{formatted}} 次点击',
  },
  'promotions.shopBoost.sheet.estimate': {
    other: '{{count}} 个在售商品 — 合计每天最高 {{amount}}',
  },
  'promotions.shopBoost.confirm.message': {
    other: '{{boosted}} 个加推商品将退出「推广」版位，不再产生每日费用。已扣除的花费仍会保留在你的账本中。',
  },
};
