// The small orders page for Ziad: /admin?token=...
// Plain HTML + a little JavaScript, no build step and no dependencies.
module.exports = function adminPage() {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>أوردرات الزوز</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 16px; background: #0d0d0d; color: #f3f3f3; font: 15px/1.6 "Segoe UI", Tahoma, sans-serif; }
  h1 { font-size: 20px; margin: 0 0 4px; color: #d4af37; }
  .sub { color: #9a9a9a; font-size: 13px; margin-bottom: 16px; }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  button, select, input { font: inherit; padding: 8px 12px; border-radius: 8px; border: 1px solid #333; background: #1a1a1a; color: #f3f3f3; }
  button { cursor: pointer; }
  button.on { background: #d4af37; color: #111; border-color: #d4af37; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { padding: 8px 6px; border-bottom: 1px solid #262626; text-align: right; vertical-align: top; }
  th { color: #d4af37; font-weight: 600; white-space: nowrap; }
  td.title { max-width: 340px; }
  .tag { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; background: #2a2a2a; }
  .new { background: #1f3b2d; color: #7fe0a8; }
  .in_progress { background: #3a3418; color: #e8cf6a; }
  .ready { background: #1e2f45; color: #7fb6ff; }
  .delivered { background: #22321f; color: #9ad47f; }
  .cancelled { background: #3a1f1f; color: #e08a8a; }
  .empty, .error { padding: 24px 0; color: #9a9a9a; }
  .error { color: #e08a8a; }
  a { color: #7fb6ff; }
</style>
</head>
<body>
<h1>أوردرات الزوز</h1>
<div class="sub" id="sub">بيانات مباشرة من الـAPI</div>
<div class="bar">
  <button data-status="" class="on">الكل</button>
  <button data-status="new">جديد</button>
  <button data-status="in_progress">شغال</button>
  <button data-status="ready">جاهز</button>
  <button data-status="delivered">اتسلّم</button>
  <button data-status="cancelled">ملغي</button>
  <button id="reload">تحديث</button>
</div>
<div id="out" class="empty">بجيب الأوردرات...</div>
<script>
(function () {
  var params = new URLSearchParams(location.search);
  var token = params.get('token') || '';
  if (!token) token = prompt('اكتب توكن الإدارة') || '';
  var out = document.getElementById('out');
  var sub = document.getElementById('sub');
  var current = '';

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function load() {
    out.className = 'empty'; out.textContent = 'بجيب الأوردرات...';
    var url = '/api/orders?limit=200' + (current ? '&status=' + encodeURIComponent(current) : '');
    fetch(url, { headers: { 'x-admin-token': token } })
      .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error((res.body.error && res.body.error.message) || 'مشكلة في السيرفر');
        var orders = res.body.orders || [];
        sub.textContent = orders.length + ' أوردر · إجمالي ' + (res.body.total || 0) + ' جنيه';
        if (!orders.length) { out.className = 'empty'; out.textContent = 'مفيش أوردرات في القسم ده.'; return; }
        var table = el('table');
        var head = el('tr');
        ['#', 'العميل', 'الموبايل', 'الطلب', 'الكمية', 'الإجمالي', 'الحالة', 'التاريخ', 'المصدر'].forEach(function (h) { head.append(el('th', null, h)); });
        table.append(head);
        orders.forEach(function (o) {
          var tr = el('tr');
          tr.append(el('td', null, String(o.id)));
          tr.append(el('td', null, o.customer_name || ''));
          var phone = el('td');
          if (o.customer_phone) { var a = el('a', null, o.customer_phone); a.href = 'https://wa.me/2' + o.customer_phone.replace(/^0/, ''); a.target = '_blank'; a.rel = 'noopener'; phone.append(a); }
          tr.append(phone);
          tr.append(el('td', 'title', o.title || ''));
          tr.append(el('td', null, String(o.quantity)));
          tr.append(el('td', null, o.total ? o.total + ' ج' : 'لسه'));
          var st = el('td'); st.append(el('span', 'tag ' + o.status, o.status)); tr.append(st);
          tr.append(el('td', null, (o.created_at || '').slice(0, 16)));
          tr.append(el('td', null, o.source === 'site' ? 'الموقع' : 'يدوي'));
          table.append(tr);
        });
        out.className = ''; out.replaceChildren(table);
      })
      .catch(function (err) { out.className = 'error'; out.textContent = err.message; });
  }

  document.querySelectorAll('[data-status]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-status]').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); current = b.getAttribute('data-status'); load();
    });
  });
  document.getElementById('reload').addEventListener('click', load);
  load();
})();
</script>
</body>
</html>`;
};
