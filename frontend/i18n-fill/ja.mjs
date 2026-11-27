// Japanese (ja) `_other` forms — ja has no plural categories.
export default {
  'settings.sync.collectionReviewBody': {
    other: '{{count}}件の保持されたコレクション作成がすでに成功している可能性があります。破棄する前にコレクションを確認してください。他の失敗した操作は再試行できます。',
  },
  'settings.sync.collectionReviewOnlyBody': {
    other: '{{count}}件の保持されたコレクション作成がすでに成功している可能性があります。破棄する前にコレクションを確認してください。',
  },
  'settings.sync.reviewBody': {
    other: '{{count}}件の保持されたウィッシュリストまたはコレクションの書き込みがすでに成功している可能性があります。破棄する前にウィッシュリストとコレクションを確認してください。他の失敗した操作は再試行できます。',
  },
  'settings.sync.reviewOnlyBody': {
    other: '{{count}}件の保持されたウィッシュリストまたはコレクションの書き込みがすでに成功している可能性があります。破棄する前にウィッシュリストとコレクションを確認してください。',
  },
  'settings.sync.collectionDiscardConfirmBody': {
    other: 'これにより{{count}}件の操作が完全に破棄されます。先にコレクションを確認してください。その中の保持されたコレクション作成はすでに成功している可能性があります。これは元に戻せません。',
  },
  'settings.sync.reviewDiscardConfirmBody': {
    other: 'これにより{{count}}件の操作が完全に破棄されます。先にウィッシュリストとコレクションを確認してください。その中の保持された書き込みはすでに成功している可能性があります。これは元に戻せません。',
  },
  'settings.security.sessions.otherCount': {
    other: 'その他{{count}}件のセッション',
  },
  'settings.security.sessions.revokedCount': {
    other: '{{count}}件のセッションを取り消しました',
  },
  'settings.security.passkeys.count': {
    other: '{{count}}個のパスキーを登録済み',
  },
  'listing.detail.buying.dispatchDays': {
    other: '{{days}}営業日以内',
  },
  'listing.qa.viewAll': {
    other: '{{count}}件の質問をすべて表示',
  },
  'commerce.auction.dock.live.bidsSoFar': {
    other: '現在{{count}}件の入札',
  },
  'commerce.auction.presentation.msg.soldWithBidsAwaiting': {
    other: '{{count}}件の入札で落札 · 支払い待ち',
  },
  'commerce.auction.presentation.a11y.bids': {
    other: '、{{count}}件の入札',
  },
  'commerce.bag.sellerItems': {
    other: '{{seller}}の{{count}}点の商品',
  },
  'commerce.bag.subtotal': {
    other: '小計（{{count}}点）',
  },
  'commerce.bag.addMore': {
    other: '{{pct}}%オフでもう{{count}}点追加',
  },
  'commerce.preBidSheet.context.preBidWord': {
    other: '入札予約',
  },
  'orders.returnCase.account.special.attachmentsRemoved.acted': {
    other: 'この返品から添付ファイルを{{count}}件削除しました',
  },
  'orders.returnCase.account.special.attachmentsRemoved.unnamed': {
    other: 'この返品から添付ファイル{{count}}件が削除されました',
  },
  'orders.returnCase.evidenceShortfall.unit': {
    other: '枚の写真',
  },
  'orders.returnCase.evidenceShortfall.aux': {
    other: '添付済み',
  },
  'galleria.desk.composer.meta.words': {
    other: '{{count}}語',
  },
  'galleria.desk.composer.meta.readSuffix': {
    other: ' · 読了まで約{{count}}分',
  },
  'galleria.desk.list.counts.drafts': {
    other: '下書き{{count}}件',
  },
  'galleria.desk.list.counts.published': {
    other: 'ストーリー{{count}}件',
  },
  'coOwn.chart.age.days': {
    other: '{{count}}日前',
  },
  'coOwn.chart.age.hours': {
    other: '{{count}}時間前',
  },
  'coOwn.chart.age.minutes': {
    other: '{{count}}分前',
  },
  'coOwn.chart.summary.template': {
    other: '{{currency}} {{range}}チャート：{{count}}本のローソク足、始値{{opened}}、高値{{high}}、安値{{low}}、最終終値{{close}}、{{change}}、出来高{{volume}}{{age}}。',
  },
  'coOwn.detail.identity.units': {
    other: '{{formatted}}口',
  },
  'coOwn.detail.related.unitsLeft': {
    other: '残り{{count}}口',
  },
  'coOwn.ownership.unitsLabel': {
    other: '{{formatted}}口',
  },
  'coOwn.diligence.ownership.holders': {
    other: '{{count}}名の保有者',
  },
  'coOwn.diligence.costs.settlementHours': {
    other: '約{{count}}時間',
  },
  'coOwn.distributions.aggregate.paymentsLine': {
    other: '{{count}}件の支払い · 最新{{date}}',
  },
  'coOwn.distributions.summary.settledCount': {
    other: '{{count}}件の決済済み分配',
  },
  'coOwn.corporateAction.deadline.closesIn': {
    other: '{{date}} · あと{{count}}日で締切',
  },
  'creator.composer.history.addFrames': {
    other: '{{count}}フレームを追加',
  },
  'creator.composer.history.uploadsResumed': {
    other: '{{count}}件のアップロードを再開しました',
  },
  'creator.mediaBrowser.nextCount': {
    other: '次へ（{{count}}）',
  },
  'creator.mediaBrowser.nextA11y': {
    other: '次へ、{{count}}件選択中',
  },
  'creator.mediaBrowser.albumA11y': {
    other: 'アルバム{{title}}、{{count}}件',
  },
  'creator.mediaBrowser.albumCount': {
    other: '{{count}}件',
  },
  'poster.activity.viewedFramesA11y': {
    other: '{{user}}が{{count}}フレームを閲覧しました',
  },
  'promotions.shopBoost.status.line': {
    other: '{{formatted}}件の広告をブースト中 · 1件あたり{{price}}/日 · 合計最大{{total}}/日',
  },
  'promotions.shopBoost.spend.impressions': {
    other: '{{formatted}}回のインプレッション',
  },
  'promotions.shopBoost.spend.taps': {
    other: '{{formatted}}回のタップ',
  },
  'promotions.shopBoost.sheet.estimate': {
    other: '公開中の出品{{count}}件 — 合計で1日あたり最大{{amount}}',
  },
  'promotions.shopBoost.confirm.message': {
    other: '{{boosted}}件のブースト中の出品はスポンサー枠から外れ、今後の日額料金はかかりません。すでに請求された支出は台帳に残ります。',
  },
};
