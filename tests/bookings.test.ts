import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingSlots, bookingCalendarSlots, bookingDateWindow, bookingDayHours, DEFAULT_WEEKLY_BOOKING_HOURS, sortBookingsUpcomingFirst, validateBooking, type DailyBookingHours } from '../src/lib/booking.ts';
import { adminCancelBooking, bookingAvailability, cancelBooking, createBooking, ownedBookings, rescheduleBooking, type BookingDependencies } from '../src/lib/server/bookings.ts';
const key = '22222222-2222-4222-8222-222222222222';
const now = Date.parse('2026-10-12T16:59:59Z'); // 23:59:59 Monday Bangkok
const body = { requestKey: key, slot: '2026-10-13T03:00:00.000Z', instrument: 'alto', service: 'basic', contactName: '  Nori  ', contactInformation: ' LINE: nori-music ', contactPhone: ' 081-234-5678 ', notes: '  careful  ', locale: 'ja' };
test('customer booking ordering puts nearest upcoming first and retains recent history/cancellations',()=>{
  const rows=[{id:'past',status:'confirmed',startAt:'2026-10-10T03:00:00Z'},{id:'far',status:'confirmed',startAt:'2026-10-15T03:00:00Z'},{id:'near',status:'confirmed',startAt:'2026-10-13T03:00:00Z'},{id:'cancelled',status:'cancelled',startAt:'2026-10-14T03:00:00Z'}];
  assert.deepEqual(sortBookingsUpcomingFirst(rows,Date.parse('2026-10-12T00:00:00Z')).map(row=>row.id),['near','far','cancelled','past']);
  assert.deepEqual(rows.map(row=>row.id),['past','far','near','cancelled']);
});
test('weekly opening range generates half-hours with an exclusive closing time', () => {
  assert.deepEqual(bookingDayHours('08:00','18:00'), DEFAULT_WEEKLY_BOOKING_HOURS['1']);
  assert.deepEqual(bookingDayHours('17:00','18:00'), {'17:00':'available','17:30':'available'});
  assert.deepEqual(bookingDayHours('22:00','23:30'), {'22:00':'available','22:30':'available','23:00':'available'});
  assert.equal(Object.keys(bookingDayHours('08:00','23:30')).at(-1), '23:00');
  for (const [from,to] of [['18:00','08:00'],['08:15','18:00'],['07:00','18:00'],['08:00','24:00'],['08:00','23:45'],['23:30','08:00']]) assert.throws(()=>bookingDayHours(from,to));
});
test('Bangkok tomorrow rolls over at local midnight; rolling two-month window exposes half-hour starts', () => {
  const slots = bookingSlots(now);
  assert.equal(slots[0].startAt, '2026-10-13T01:00:00.000Z');
  assert.equal(slots.at(-1)?.startAt, '2026-12-11T10:00:00.000Z');
  assert.equal(slots.length, 836);
  assert.equal(bookingSlots(now + 1000)[0].startAt, '2026-10-13T01:00:00.000Z');
  assert.deepEqual(bookingDateWindow(now), { from: '2026-10-12', to: '2026-12-12' });
  for (const s of slots) assert.equal(Date.parse(s.endAt) - Date.parse(s.startAt), 3600000);
});
test('calendar month bounds include today and clamp month-end dates in Bangkok', () => {
  assert.deepEqual(bookingDateWindow(Date.parse('2026-10-31T12:00:00Z')), { from: '2026-10-31', to: '2026-12-31' });
  assert.deepEqual(bookingDateWindow(Date.parse('2026-12-31T12:00:00Z')), { from: '2026-12-31', to: '2027-02-28' });
  const today = Date.parse('2026-10-20T12:00:00Z'); // 19:00 Bangkok: day remains editable, starts are too early to book.
  const calendar = bookingCalendarSlots(today);
  assert.ok(calendar.some(slot => slot.startAt === '2026-10-20T01:00:00.000Z'));
  assert.ok(calendar.some(slot => slot.startAt === '2026-12-18T10:00:00.000Z'));
  assert.ok(!calendar.some(slot => slot.startAt.startsWith('2026-12-21')));
  assert.ok(bookingSlots(today).every(slot => Date.parse(slot.startAt) > today));
});
test('booking canonical IDs, strict schema, notes bounds and locale determine fingerprint', async () => {
  const valid = await validateBooking(body, now);
  assert.equal(valid.notes, 'careful');
  assert.equal(valid.contactName, 'Nori');
  assert.equal(valid.contactInformation, 'LINE: nori-music');
  assert.equal(valid.contactPhone, '081-234-5678');
  assert.equal(valid.locale, 'ja');
  assert.equal((await validateBooking({ ...body, locale: undefined }, now)).locale, 'en');
  assert.equal(valid.fingerprint, (await validateBooking({ ...body, notes: 'careful' }, now)).fingerprint);
  assert.notEqual(valid.fingerprint, (await validateBooking({ ...body, locale: 'th' }, now)).fingerprint);
  assert.notEqual(valid.fingerprint, (await validateBooking({ ...body, contactInformation: 'Phone 0812345678' }, now)).fingerprint);
  assert.notEqual(valid.fingerprint, (await validateBooking({ ...body, contactPhone: '0899999999' }, now)).fingerprint);
  for (const patch of [{ contactPhone: undefined }, { contactPhone: '' }, { contactPhone: '12345' }, { contactPhone: 'call me' }, { contactPhone: '08123456789012345678901234567890' }, { contactPhone: 8123456789 }, { contactName: '' }, { contactName: 'x'.repeat(121) }, { contactInformation: '' }, { contactInformation: 'x'.repeat(501) }, { contactInformation: 'LINE:\u0000bad' }])
    await assert.rejects(validateBooking({ ...body, ...patch }, now));
  for (const patch of [{ requestKey: 'bad' }, { instrument: 'Alto' }, { instrument: ['alto'] }, { service: 'Basic' }, { instrument: 'bassoon', service: 'basic' }, { locale: 'xx' }, { notes: 'x'.repeat(2001) }, { customerId: key }, { email: 'attacker@example.test' }, { slot: '2026-10-12T03:00:00Z' }, { slot: '2026-10-18T03:00:00Z' }, { slot: '2027-01-12T03:00:00Z' }, { slot: '2026-10-13T19:00:00Z' }, { slot: '2026-10-13T03:00:01Z' }])
    await assert.rejects(validateBooking({ ...body, ...patch }, now));
});
function fixture() {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const customer = { id: key, googleSubject: 'google-stable', email: 'server@example.test', name: 'Name', phone: null, shippingAddress: null };
  const deps: BookingDependencies = { now: () => now, customer: async () => customer,
    rpc: async <T>(name: string, args: Record<string, unknown>) => { calls.push({ name, args }); return { id: key, customerId: key, requestKey: key, fingerprint: args.p_fingerprint, startAt: body.slot, endAt: '2026-10-13T04:00:00.000Z', instrument: 'alto', service: 'basic', notes: 'careful', locale: 'ja', status: 'confirmed', createdAt: '2026-10-12T00:00:00Z' } as T; },
    select: async <T>(_table: string, filters: Record<string, string>) => {
      if (filters.request_key) return [] as T[];
      if (filters.select === 'start_at,end_at') return [] as T[];
      assert.equal(filters.customer_id, `eq.${key}`);
      return [{ id: key, customer_id: key, start_at: body.slot, end_at: '2026-10-13T04:00:00Z', instrument: 'alto', service: 'basic', notes: 'careful', locale: 'ja', status: 'confirmed', created_at: '2026-10-12T00:00:00Z' }] as T[];
    } };
  return { calls, deps };
}
test('creation resolves stable server customer and passes validated immutable locale to one atomic RPC', async () => {
  const f = fixture();
  const result = await createBooking(new Request('https://shop.test'), body, f.deps);
  assert.equal(result.id, key);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].name, 'create_booking');
  assert.equal(f.calls[0].args.p_customer_id, key);
  assert.equal(f.calls[0].args.p_locale, 'ja');
  assert.equal(f.calls[0].args.p_contact_name, 'Nori');
  assert.equal(f.calls[0].args.p_contact_information, 'LINE: nori-music');
  assert.equal('customerId' in result, false);
  assert.equal('fingerprint' in result, false);
});
test('creation rejects a slot taken in the database or Google Calendar before reserving it', async () => {
  const databaseBusy = fixture();
  databaseBusy.deps.select = async <T>(_table: string, filters: Record<string, string>) =>
    filters.select === 'start_at,end_at' ? [{ start_at: body.slot, end_at: '2026-10-13T04:00:00.000Z' }] as T[] : [];
  await assert.rejects(createBooking(new Request('https://shop.test'), body, databaseBusy.deps), /booking_conflict/);
  assert.equal(databaseBusy.calls.length, 0);

  const calendarBusy = fixture();
  calendarBusy.deps.calendarAvailability = async () => [];
  await assert.rejects(createBooking(new Request('https://shop.test'), body, calendarBusy.deps), /booking_conflict/);
  assert.equal(calendarBusy.calls.length, 0);
});
test('an identical booking retry reaches the database idempotency check without rechecking its occupied slot', async () => {
  const f = fixture();
  f.deps.select = async <T>(_table: string, filters: Record<string, string>) =>
    filters.request_key ? [{ id: key }] as T[] : filters.select === 'start_at,end_at' ? [] as T[] : [];
  f.deps.calendarAvailability = async () => { throw Error('availability must not be queried for an idempotent retry'); };
  const result = await createBooking(new Request('https://shop.test'), body, f.deps);
  assert.equal(result.id, key);
  assert.equal(f.calls[0].name, 'create_booking');
});
test('availability reports whether the result came from Google Calendar', async () => {
  const f = fixture();
  f.deps.calendarAvailability = async slots => slots.slice(1);
  const result = await bookingAvailability(f.deps);
  assert.equal(result.source, 'google-calendar');
  assert.equal(result.slots[0].startAt, bookingSlots(now)[1].startAt);
});
test('admin availability remains editable when Google fails, while public availability fails closed', async () => {
  const f = fixture();
  f.deps.calendarAvailability = async () => { throw Error('transport_http_503'); };
  const admin = await bookingAvailability(f.deps, { googleFailure: 'unavailable' });
  assert.equal(admin.source, 'unavailable');
  assert.equal(admin.availabilityError, 'google_calendar_unavailable');
  assert.ok(admin.calendarSlots.some(slot => slot.status === 'unavailable'));
  assert.deepEqual(admin.slots, []);
  await assert.rejects(bookingAvailability(f.deps), /transport_http_503/);
});
test('booking contact details are projected only for the authorized admin calendar', async()=>{
 const f=fixture();f.deps.calendarAvailability=async slots=>slots;
 f.deps.select=async <T>(_table:string,filters:Record<string,string>)=>filters.select?.includes('customer_snapshot')?[{id:key,start_at:body.slot,end_at:'2026-10-13T04:00:00.000Z',status:'confirmed',instrument:'alto',service:'basic',notes:'careful',customer_snapshot:{contactName:'Nori',contactInformation:'LINE: nori-music'}}] as T[]:filters.select==='start_at,end_at'?[{start_at:body.slot,end_at:'2026-10-13T04:00:00.000Z'}] as T[]:[];
 const publicResult=await bookingAvailability(f.deps);assert.equal('bookings' in publicResult,false);
 const admin=await bookingAvailability(f.deps,{includePast:true,includeAdminDetails:true});assert.deepEqual(admin.bookings?.[0],{id:key,startAt:body.slot,endAt:'2026-10-13T04:00:00.000Z',status:'confirmed',instrument:'alto',service:'basic',notes:'careful',contactName:'Nori',contactInformation:'LINE: nori-music',contactPhone:''});
});
test('admin calendar does not duplicate a booked slot when Supabase uses a UTC offset', async()=>{
 const f=fixture();f.deps.calendarAvailability=async slots=>slots;
 const offsetStart=body.slot.replace('.000Z','+00:00');
 f.deps.select=async <T>(_table:string,filters:Record<string,string>)=>filters.select?.includes('customer_snapshot')
  ?[{id:key,start_at:offsetStart,end_at:'2026-10-13T04:00:00+00:00',status:'confirmed',instrument:'alto',service:'basic',notes:'',customer_snapshot:{contactName:'Nori',contactInformation:'LINE: nori'}}] as T[]
  :[] as T[];
 const calendar=await bookingAvailability(f.deps,{includePast:true,includeAdminDetails:true});
 assert.equal(calendar.calendarSlots.filter(slot=>Date.parse(slot.startAt)===Date.parse(body.slot)).length,1);
 assert.equal(calendar.bookings?.[0]?.startAt,offsetStart);
});
test('public calendar omits past starts, admin calendar retains today, and database range ends after the final Bangkok day', async () => {
  const f = fixture();
  f.deps.calendarAvailability = async slots => slots;
  let filtersSeen: Record<string, string> = {};
  f.deps.select = async <T>(_table: string, filters: Record<string, string>) => {
    filtersSeen = filters;
    return [] as T[];
  };
  const publicResult = await bookingAvailability(f.deps);
  assert.equal(publicResult.from, '2026-10-12');
  assert.equal(publicResult.to, '2026-12-12');
  assert.ok(publicResult.calendarSlots.every(slot => Date.parse(slot.startAt) > now));
  assert.equal(filtersSeen.start_at, 'lt.2026-12-12T17:00:00.000Z');
  const adminResult = await bookingAvailability(f.deps, { includePast: true });
  assert.ok(adminResult.calendarSlots.some(slot => slot.startAt.startsWith('2026-10-12')));
});
test('owned booking reads filter stable customer; malformed ID and missing owned record fail', async () => {
  const f = fixture();
  assert.equal((await ownedBookings(new Request('https://shop.test'), undefined, f.deps)).length, 1);
  let newestOrder = '';
  f.deps.select = async <T>(_table: string, filters: Record<string, string>) => {
    newestOrder = filters.order;
    return [{ id: key, customer_id: key, archived_at: null, start_at: body.slot, end_at: '2026-10-13T04:00:00Z', instrument: 'alto', service: 'basic', notes: 'careful', locale: 'ja', status: 'confirmed', created_at: '2026-10-12T00:00:00Z' }] as T[];
  };
  assert.equal((await ownedBookings(new Request('https://shop.test'), undefined, f.deps)).length, 1);
  assert.equal(newestOrder, 'created_at.desc');
  let archivedFilter = '';
  f.deps.select = async <T>(_table: string, filters: Record<string, string>) => {
    archivedFilter = filters.archived_at;
    return [] as T[];
  };
  assert.deepEqual(await ownedBookings(new Request('https://shop.test'), undefined, f.deps), []);
  assert.equal(archivedFilter, 'is.null');
  await assert.rejects(ownedBookings(new Request('https://shop.test'), 'bad', f.deps));
  f.deps.select = async () => [];
  await assert.rejects(ownedBookings(new Request('https://shop.test'), key, f.deps), /booking_not_found/);
});

test('admin cancellation requires a reason and passes only the authenticated actor to the atomic RPC', async () => {
  const calls: Array<{name:string;args:Record<string,unknown>}> = [];
  const deps = {
    now: () => now,
    admin: async () => 'google-admin-subject',
    rpc: async <T>(name:string,args:Record<string,unknown>) => {
      calls.push({name,args});
      return {id:key,status:'cancelled',cancelledBy:'admin',cancellationReason:args.p_reason} as T;
    },
  };
  const request = new Request('https://shop.test');
  for (const reason of ['', '  ', 'x'.repeat(501), 'bad\u0000reason']) {
    await assert.rejects(adminCancelBooking(request,key,{reason},deps), /invalid_booking/);
  }
  assert.equal(calls.length,0);
  const result=await adminCancelBooking(request,key,{reason:'  Workshop unavailable  '},deps);
  assert.equal(result.cancellationReason,'Workshop unavailable');
  assert.equal(result.cancelledBy,'admin');
  assert.deepEqual(calls,[{name:'admin_cancel_booking',args:{p_booking_id:key,p_reason:'Workshop unavailable',p_actor:'google-admin-subject'}}]);
  await assert.rejects(adminCancelBooking(request,'bad',{reason:'x'},deps),/invalid_booking/);
});

test('customer booking list includes an admin cancellation reason only from owned rows', async () => {
  const f=fixture();
  f.deps.select=async <T>() => [{id:key,customer_id:key,start_at:body.slot,end_at:'2026-10-13T04:00:00Z',instrument:'alto',service:'basic',notes:'',locale:'en',status:'cancelled',created_at:'2026-10-12T00:00:00Z',cancelled_by:'admin',cancellation_reason:'Workshop unavailable'}] as T[];
  const [booking]=await ownedBookings(new Request('https://shop.test'),undefined,f.deps);
  assert.equal(booking.cancelledBy,'admin');
  assert.equal(booking.cancellationReason,'Workshop unavailable');
});

test('rescheduling uses current availability and cancellation stays owner-scoped and idempotent', async () => {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const nextSlot = '2026-10-13T04:00:00.000Z';
  const deps: BookingDependencies = {
    now: () => now,
    customer: async () => ({ id: key, googleSubject: 'google-stable', email: 'server@example.test', name: 'Name', phone: null, shippingAddress: null }),
    select: async <T>(_table: string, filters: Record<string, string>) => {
      if (filters.request_key) return [] as T[];
      if (filters.select === 'start_at,end_at') return [] as T[];
      return [{ id: key, customer_id: key, archived_at: null, start_at: body.slot, end_at: '2026-10-13T04:00:00Z', instrument: 'alto', service: 'basic', notes: 'careful', locale: 'ja', status: 'confirmed', created_at: '2026-10-12T00:00:00Z' }] as T[];
    },
    calendarAvailability: async slots => slots,
    rpc: async <T>(name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return {
        id: key, customerId: key, requestKey: key, fingerprint: 'a'.repeat(64),
        startAt: name === 'reschedule_booking' ? args.p_start_at : body.slot,
        endAt: name === 'reschedule_booking' ? args.p_end_at : '2026-10-13T04:00:00.000Z',
        instrument: 'alto', service: 'basic', notes: 'careful', locale: 'ja',
        status: name === 'cancel_booking' ? 'cancelled' : 'confirmed', createdAt: '2026-10-12T00:00:00Z',
      } as T;
    },
  };
  const request = new Request('https://shop.test');
  const moved = await rescheduleBooking(request, key, { changeKey: key, slot: nextSlot }, deps);
  assert.equal(moved.startAt, nextSlot);
  assert.equal(calls[0].name, 'reschedule_booking');
  assert.equal(calls[0].args.p_customer_id, key);
  const cancelled = await cancelBooking(request, key, deps);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(calls[1].name, 'cancel_booking');
  assert.equal(calls[1].args.p_customer_id, key);
  await assert.rejects(rescheduleBooking(request, key, { changeKey: 'bad', slot: nextSlot }, deps), /invalid_booking/);
});

test('reschedule retries can reach the idempotent RPC after their new slot becomes occupied', async () => {
  const nextSlot = '2026-10-13T04:00:00.000Z';
  let currentSlot = body.slot;
  let availabilityChecks = 0;
  let rpcCalls = 0;
  const deps: BookingDependencies = {
    now: () => now,
    customer: async () => ({ id: key, googleSubject: 'google-stable', email: 'server@example.test', name: 'Name', phone: null, shippingAddress: null }),
    select: async <T>(_table: string, filters: Record<string, string>) => {
      if (filters.select === 'start_at,end_at') return [{ start_at: currentSlot, end_at: new Date(Date.parse(currentSlot) + 3600000).toISOString() }] as T[];
      return [{ id: key, customer_id: key, start_at: currentSlot, end_at: new Date(Date.parse(currentSlot) + 3600000).toISOString(), instrument: 'alto', service: 'basic', notes: '', locale: 'en', status: 'confirmed', created_at: '2026-10-12T00:00:00Z' }] as T[];
    },
    calendarAvailability: async slots => { availabilityChecks++; return slots; },
    rpc: async <T>(_name: string, args: Record<string, unknown>) => {
      rpcCalls++;
      if (rpcCalls === 1) currentSlot = (args.p_start_at as string).replace('.000Z', '+00:00');
      return { id: key, customerId: key, requestKey: key, fingerprint: '', startAt: currentSlot,
        endAt: new Date(Date.parse(currentSlot) + 3600000).toISOString(), instrument: 'alto', service: 'basic', notes: '', locale: 'en', status: 'confirmed', createdAt: '2026-10-12T00:00:00Z' } as T;
    },
  };
  const request = new Request('https://shop.test');
  const change = { changeKey: key, slot: nextSlot };
  assert.equal(Date.parse((await rescheduleBooking(request, key, change, deps)).startAt), Date.parse(nextSlot));
  assert.equal(Date.parse((await rescheduleBooking(request, key, change, deps)).startAt), Date.parse(nextSlot));
  assert.equal(availabilityChecks, 1);
  assert.equal(rpcCalls, 2);
  await assert.rejects(rescheduleBooking(request, key, { changeKey: key, slot: body.slot }, deps), /booking_conflict/);
});

test('reschedule validates database timestamps by instant while rejecting different times', async () => {
  const f = fixture();
  const nextSlot = bookingSlots(now)[1];
  f.deps.rpc = async <T>() => ({ id: key, customerId: key, status: 'confirmed',
    startAt: nextSlot.startAt.replace('.000Z', '+00:00'),
    endAt: nextSlot.endAt.replace('.000Z', '+00:00'),
  }) as T;
  const request = new Request('https://shop.test');
  const change = { changeKey: key, slot: nextSlot.startAt };
  assert.equal(Date.parse((await rescheduleBooking(request, key, change, f.deps)).endAt), Date.parse(nextSlot.endAt));
  for (const patch of [{ startAt: body.slot }, { endAt: body.slot }, { startAt: 'invalid' }, { customerId: 'foreign' }]) {
    f.deps.rpc = async <T>() => ({ id: key, customerId: key, status: 'confirmed', ...nextSlot, ...patch }) as T;
    await assert.rejects(rescheduleBooking(request, key, change, f.deps), /booking_conflict/);
  }
});

test('date overrides change only the selected day and an empty override closes it',()=>{const overrides:DailyBookingHours={'2026-10-13':{},'2026-10-14':{'12:00':'available','12:30':'available','13:00':'contact_directly','13:30':'contact_directly'}};const slots=bookingCalendarSlots(now,DEFAULT_WEEKLY_BOOKING_HOURS,overrides);assert.equal(slots.some(s=>s.startAt.startsWith('2026-10-13')),false);const day=slots.filter(s=>s.startAt.startsWith('2026-10-14'));assert.deepEqual(day.map(s=>s.startAt.slice(11,16)),['05:00','05:30','06:00']);assert.equal(day[2].status,'contact_directly');assert.ok(slots.some(s=>s.startAt==='2026-10-15T01:00:00.000Z'));});

test('admin calendar marks every 30-minute row busy when a Google Calendar event touches it, even outside opening hours', async () => {
  const f = fixture();
  f.deps.calendarAvailability = async slots => slots.filter(slot => !(Date.parse(slot.startAt) < Date.parse('2026-10-13T15:00:00Z') && Date.parse(slot.endAt) > Date.parse('2026-10-13T09:00:00Z')));
  f.deps.select = async <T>() => [] as T[];
  let busyAsked = 0;
  // Calendar event 16:00-22:00 Bangkok on Tuesday 2026-10-13 (09:00Z-15:00Z).
  f.deps.calendarBusy = async () => { busyAsked++; return [['2026-10-13T09:00:00Z', '2026-10-13T15:00:00Z']]; };
  const admin = await bookingAvailability(f.deps, { includePast: true, includeAdminDetails: true });
  const status = (iso: string) => admin.calendarSlots.find(slot => slot.startAt === iso)?.status;
  for (const bangkok of ['18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30']) {
    const utc = `${String(Number(bangkok.slice(0, 2)) - 7).padStart(2, '0')}:${bangkok.slice(3)}`;
    assert.equal(status(`2026-10-13T${utc}:00.000Z`), 'unavailable', `${bangkok} should be busy`);
  }
  assert.equal(status('2026-10-13T15:00:00.000Z'), undefined); // 22:00 is free again
  assert.equal(status('2026-10-13T08:30:00.000Z'), 'unavailable'); // 15:30 one-hour slot touches 16:00
  await bookingAvailability(f.deps);
  assert.equal(busyAsked, 1, 'public availability must not run the extra admin lookup');
  f.deps.calendarBusy = async () => { throw Error('transport_http_503'); };
  const fallback = await bookingAvailability(f.deps, { includePast: true, includeAdminDetails: true });
  assert.ok(fallback.calendarSlots.length > 0);
});
