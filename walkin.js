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

  /* "No plate" placeholders staff type when a vehicle has no number: NA, N/A, 0000, MP48NA, MP480000 ...
     They are shared by many different vehicles, so they must never be used to search, match or warn about duplicates. */
  function isPlaceholderPlate(s) {
    var p = normalizePlate(s).replace(/\//g, '');
    if (!p) return true;
    if (/^(NA|NIL|NONE|NOPLATE|NOPLT|NOREG|NEW|UNKNOWN|TEMP)$/.test(p)) return true;
    if (/^[A-Z]{2}\d{1,2}NA$/.test(p)) return true;
    if (/0{4,}$/.test(p)) return true;
    return false;
  }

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
  /* F17-B: linking helpers. A walk-in ID that was linked later still resolves to the real mobile (customer_aliases),
     so a page that was open during the link keeps working and silently uses the real number. */
  async function resolveMobile(sb, id) {
    if (!isWalkinId(id)) return id;
    try { var r = await sb.rpc('resolve_mobile', { p_id: id }); if (r.error || !r.data) return id; return r.data; } catch (e) { return id; }
  }
  async function linkWalkin(sb, walkinId, mobile, name, by) {
    var r = await sb.rpc('link_walkin', { p_walkin: walkinId, p_mobile: mobile, p_name: name || '', p_by: by || 'unknown' });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }
  async function linkOldVehicle(sb, vehicleId, mobile, name, by) {
    var r = await sb.rpc('link_old_vehicle', { p_vehicle: String(vehicleId), p_mobile: mobile, p_name: name || '', p_by: by || 'unknown' });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }
  async function unlinkCustomer(sb, linkId, by) {
    var r = await sb.rpc('unlink_customer', { p_link: linkId, p_by: by || 'unknown' });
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
    var nameLike = /[A-Za-z]{3}/.test(q) && !isPlaceholderPlate(q);   /* 3+ letters in a row = a name/area, not a plate */
    function kindOf(m) { return isWalkinId(m) ? 'walkin' : (isOldWalkin(m) ? 'old' : 'registered'); }
    if (wid) {
      var c = await sb.from('customers').select('mobile_number,name,address,vehicles(id,reg_number,brand,make_model,color)').eq('mobile_number', wid).maybeSingle();
      if (!c.data) {   /* linked later? follow the walk-in number to the real customer */
        var real = await resolveMobile(sb, wid);
        if (real && real !== wid) c = await sb.from('customers').select('mobile_number,name,address,vehicles(id,reg_number,brand,make_model,color)').eq('mobile_number', real).maybeSingle();
      }
      if (c.data) {
        var vs = c.data.vehicles || [];
        var kd = kindOf(c.data.mobile_number);
        if (!vs.length) out.push({ vehicle: null, customer: c.data, kind: kd });
        vs.forEach(function (v) { out.push({ vehicle: v, customer: c.data, kind: kd }); });
      }
    }
    if (plate.length >= 3 && !isPlaceholderPlate(plate)) {
      var r = await sb.from('vehicles').select('id,reg_number,brand,make_model,color,customer_mobile,customers(mobile_number,name,address)')
        .ilike('reg_number', '%' + plate.replace(/[%_]/g, '') + '%').limit(30);
      (r.data || []).filter(function (v) { return !isPlaceholderPlate(v.reg_number); }).forEach(function (v) {
        var cu = v.customers || { mobile_number: v.customer_mobile, name: '', address: '' };
        if (out.some(function (o) { return o.vehicle && o.vehicle.id === v.id; })) return;
        out.push({ vehicle: v, customer: cu, kind: kindOf(v.customer_mobile) });
      });
    }
    /* customer NAME or AREA (e.g. RAMESH, GANJ) - for people with no plate and no mobile */
    if (nameLike) {
      var term = q.replace(/[%_,()*]/g, ' ').trim();
      var nr = await sb.from('customers').select('mobile_number,name,address,vehicles(id,reg_number,brand,make_model,color)')
        .or('name.ilike.%' + term + '%,address.ilike.%' + term + '%').limit(20);
      (nr.data || []).forEach(function (c) {
        var vs = c.vehicles || [], k = kindOf(c.mobile_number);
        if (!vs.length) { out.push({ vehicle: null, customer: c, kind: k }); return; }
        vs.forEach(function (v) {
          if (out.some(function (o) { return o.vehicle && o.vehicle.id === v.id; })) return;
          out.push({ vehicle: v, customer: c, kind: k });
        });
      });
    }
    /* last bill (amount + date) of each vehicle found - helps staff pick the right one */
    try {
      var ids = out.filter(function (o) { return o.vehicle; }).map(function (o) { return o.vehicle.id; });
      if (ids.length) {
        var jr = await sb.from('job_cards').select('vehicle_id,total_invoice_value,created_at,closed_at,status')
          .in('vehicle_id', ids).order('created_at', { ascending: false }).limit(400);
        var seen = {};
        (jr.data || []).forEach(function (j) { if (j.status !== 'Cancelled' && !seen[j.vehicle_id]) seen[j.vehicle_id] = j; });
        out.forEach(function (o) { o.last = o.vehicle ? (seen[o.vehicle.id] || null) : null; });
      }
    } catch (e) { /* last-bill info is optional */ }
    out = out.slice(0, 40);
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
    mobileDisplay: mobileDisplay, normalizePlate: normalizePlate, isPlaceholderPlate: isPlaceholderPlate,
    createWalkin: createWalkin, convertWalkin: convertWalkin, search: walkinSearch,
    resolveMobile: resolveMobile, linkWalkin: linkWalkin, linkOldVehicle: linkOldVehicle, unlinkCustomer: unlinkCustomer };
})(window);
