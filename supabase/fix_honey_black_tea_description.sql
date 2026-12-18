-- 蜜香紅茶商品描述更正（2026-12-19）
-- 依據：docs/owner-source-quotes.md §3A.4——不是每批都被小綠葉蟬叮咬，
-- 叮咬批次較少、焙火批次較多；沒被叮咬的批次靠焙火帶出蜜糖香與糖香。
-- 舊描述「因小綠葉蟬自然叮咬而帶出天然蜜香」把它寫成每一批都是，屬不實宣稱。
-- 只在描述仍是舊版時才更新（避免覆蓋後台後來手動改過的內容）。

update products
set
  description =
    '揉成球形的蜜香紅茶。依批次不同，有的以焙火帶出蜜糖香與糖香，有的使用小綠葉蟬叮咬過的茶菁、帶天然蜜香。茶湯呈琥珀紅色，滋味醇厚圓潤，回甘持久。',
  description_en =
    'A ball-rolled honey black tea. Depending on the batch, its sweetness comes either from the roast, which brings out honeyed, sugary notes, or from leaves bitten by the tea green leafhopper, which carry a natural honey aroma. The liquor is amber red, mellow and smooth, with a long-lasting sweet aftertaste.'
where slug = 'honey-black-tea'
  and description like '因小綠葉蟬自然叮咬%';
