/* ============================================================================
 * walkin.js  --  Phase 17 / F17  Walk-in customer helpers (shared by all pages)
 *   Stored ID  : WIYYMMNNNN  (10 characters, e.g. WI26120001)
 *   Shown as   : YYMMNNN     (7 digits, e.g. 2612001)  -> "RAMESH - GANJ (2612001)"
 *   Old walk-ins (mobile 0000000000) are shown as "Walk-in (old record)".
 * Needs the F17 database script (create_walkin / convert_walkin) to be run once.
 * ========================================================================== */
(function (w) {
  'use strict';
  var OLD = '0000000000';

  function isWalkinId(m) { return /^WI\d{8}$/.test(String(m || '')); }
  function isOldWalkin(m) { return String(m || '') === OLD; }
  function isRealMobile(m) { return /^\d{10}$/.test(String(m || '')) && String(m) !== OLD; }

  /* WI26120001 -> 2612001 ; (if a month ever passes 999: WI26121000 -> 26121000) */
  function walkinShort(id) {
    if (!isWalkinId(id)) return String(id || '');
    var ym = id.slice(2, 6), seq = id.slice(6);
    return ym + (parseInt(seq, 10) < 1000 ? seq.slice(1) : seq);
  }
  /* "2612001" or "26120001"/"26121000" or "WI26120001" -> "WI26120001" ; else null */
  function walkinIdFromShort(s) {
    s = String(s || '').trim().toUpperCase().replace(/\s+/g, '');
    if (isWalkinId(s)) return s;
    if (/^\d{7}$/.test(s)) return 'WI' + s.slice(0, 4) + '0' + s.slice(4);
    if (/^\d{8}$/.test(s)) return 'WI' + s;
    return null;
  }
  /* The one label used on screens, bills and tickets */
  function customerLabel(cust) {
    var m = cust && (cust.mobile_number || cust.customer_mobile);
    var nm = (cust && cust.name) ? String(cust.name).trim() : '';
    if (isOldWalkin(m)) return 'Walk-in (old record)';
    if (isWalkinId(m)) {
      var area = (cust && cust.address) ? String(cust.address).trim() : '';
      return (nm || 'WALK-IN') + (area ? ' - ' + area : '') + ' (' + walkinShort(m) + ')';
    }
    return nm || String(m || 'Walk-in');
  }
  /* What to show where a mobile number used to be shown */
  function mobileDisplay(m) {
    if (isWalkinId(m)) return 'Walk-in ' + walkinShort(m);
    if (isOldWalkin(m)) return 'Walk-in (old record)';
    return m || '--';
  }
  function normalizePlate(s) { return String(s || '').toUpperCase().replace(/[\s\-\.]/g, ''); }

  /* Make the next walk-in customer. Returns the new WI id. */
  async function createWalkin(sb, name, address) {
    var r = await sb.rpc('create_walkin', { p_name: name, p_address: address });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }
  /* Move everything of a walk-in to a real mobile (all-or-nothing). */
  async function convertWalkin(sb, walkinId, mobile, by) {
    var r = await sb.rpc('convert_walkin', { p_walkin: walkinId, p_mobile: mobile, p_by: by || 'unknown' });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }
  /* Search by vehicle number (full or part) or by the 7/8-digit walk-in number.
     Returns rows: { vehicle, customer, kind }  kind = walkin | old | registered */
  async function walkinSearch(sb, q) {
    q = String(q || '').trim();
    var out = [];
    var plate = normalizePlate(q);
    var wid = walkinIdFromShort(q);
    function kindOf(m) { return isWalkinId(m) ? 'walkin' : (isOldWalkin(m) ? 'old' : 'registered'); }
    if (wid) {
      var c = await sb.from('customers').select('mobile_number,name,address,vehicles(id,reg_number,brand,make_model,color)').eq('mobile_number', wid).maybeSingle();
      if (c.data) {
        var vs = c.data.vehicles || [];
        if (!vs.length) out.push({ vehicle: null, customer: c.data, kind: 'walkin' });
        vs.forEach(function (v) { out.push({ vehicle: v, customer: c.data, kind: 'walkin' }); });
      }
    }
    if (plate.length >= 3) {
      var r = await sb.from('vehicles').select('id,reg_number,brand,make_model,color,customer_mobile,customers(mobile_number,name,address)')
        .ilike('reg_number', '%' + plate.replace(/[%_]/g, '') + '%').limit(30);
      (r.data || []).forEach(function (v) {
        var cu = v.customers || { mobile_number: v.customer_mobile, name: '', address: '' };
        if (out.some(function (o) { return o.vehicle && o.vehicle.id === v.id; })) return;
        out.push({ vehicle: v, customer: cu, kind: kindOf(v.customer_mobile) });
      });
    }
    /* exact full-plate matches first */
    out.sort(function (a, b) {
      var ea = a.vehicle && normalizePlate(a.vehicle.reg_number) === plate ? 0 : 1;
      var eb = b.vehicle && normalizePlate(b.vehicle.reg_number) === plate ? 0 : 1;
      return ea - eb;
    });
    return out;
  }

  w.Walkin = { isWalkinId: isWalkinId, isOldWalkin: isOldWalkin, isRealMobile: isRealMobile,
    walkinShort: walkinShort, walkinIdFromShort: walkinIdFromShort, customerLabel: customerLabel,
    mobileDisplay: mobileDisplay, normalizePlate: normalizePlate,
    createWalkin: createWalkin, convertWalkin: convertWalkin, search: walkinSearch };
})(window);
