/// Semua pesan antara app dan layanan `griphub server`, pasangan dari `packages/link/src/hp/pesan.ts`. Berkas contoh di
/// `test/fixtures/hp` dibaca oleh kedua sisi, jadi keduanya tidak bisa berbeda diam-diam.
library;

import 'dart:convert';

import 'bentuk.dart';

export 'bentuk.dart' show BentukSalah, Isi;

/// Versi bahasa. Harus sama dengan `HP_VERSION` di `versi.ts`.
const versiBahasa = 1;

abstract final class Batas {
  static const teks = 512 * 1024, potongGambar = 512 * 1024;

  /// Ukuran dan jumlah lampiran hanya dibatasi disk server; angka ini sekadar penjaga bentuk pesan.
  static const lampiran = 1 << 40, lampiranSekali = 2000;

  /// Yang masih diterima server sebelum 0.19.0.
  static const lampiranLama = 10 * 1024 * 1024, lampiranSekaliLama = 8;
}

final _nomor = bulat(0, 9007199254740991);
final _chat = id();
final _entri = id(64);
final _ref = id(64);
final _path = teks(4096, 1);
final _heksa = RegExp(r'^[0-9a-f]{64}$');
Object? _hex64(Object? v, String di) {
  final s = teks(64, 64)(v, di)! as String;
  if (!_heksa.hasMatch(s)) throw BentukSalah(di, 'harus heksadesimal');
  return s;
}

final _host = RegExp(r'^(?:ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|ssh-rsa) [A-Za-z0-9+/]{43}$');
Object? _kunciHost(Object? v, String di) {
  final s = teks(100, 1)(v, di)! as String;
  if (!_host.hasMatch(s)) throw BentukSalah(di, 'harus kunci server');
  return s;
}

const _modeHp = ['ask_risky', 'ask_all', 'plan', 'bypass'];
const tingkatBerpikir = ['off', 'low', 'medium', 'high', 'max'];

final _foto = benda({
  'sha': _hex64,
  'mime': salahSatu(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
});
final _kiriman = benda({'sha': _hex64, 'name': teks(200, 1), 'size': bulat(1, Batas.lampiran)});
final _pesanan = <String, Object>{'ref': _ref, 'text': teks(Batas.teks), 'images': boleh(daftar(_foto, Batas.lampiranSekali)), 'files': boleh(daftar(_kiriman, Batas.lampiranSekali))};

// --- dari app --------------------------------------------------------------------------------------------------------

final _waktu = benda({'kind': salahSatu(['once', 'daily', 'workdays', 'weekly']), 'at': boleh(bulat()), 'time': boleh(teks(5, 5)), 'day': boleh(bulat(0, 6))});

/// Waktu otomasi: juga selang, dan beberapa hari serta jam. Hanya kalau server bisa `check`.
final _irama = benda({
  'kind': salahSatu(['once', 'daily', 'workdays', 'weekly', 'every', 'days']), 'at': boleh(bulat()), 'time': boleh(teks(5, 5)), 'day': boleh(bulat(0, 6)), //
  'every': boleh(bulat(1, 1440)), 'from': boleh(teks(5, 5)), 'to': boleh(teks(5, 5)), 'days': boleh(daftar(bulat(0, 6), 7)), 'times': boleh(daftar(teks(5, 5), 24)),
});

final dariHp = Jenis('t', {
  'hello': {'id': _nomor, 'v': bulat(1, 1000), 'app': teks(40, 1), 'lang': salahSatu(['id', 'en']), 'tz': boleh(teks(64)), 'can': boleh(daftar(teks(32), 64))},
  'ping': {'id': _nomor, 'bg': boleh(yaTidak)},
  'pong': {},
  'chats.list': {'id': _nomor, 'q': boleh(teks(200)), 'folder': boleh(_path), 'archived': boleh(yaTidak), 'after': boleh(teks(80)), 'limit': boleh(bulat(1, 200))},
  'chat.new': {'id': _nomor, 'folder': _path, 'model': boleh(teks(200, 1)), 'thinking': boleh(salahSatu(tingkatBerpikir)), 'mode': boleh(salahSatu(_modeHp)), ..._pesanan, 'shared': boleh(yaTidak)},
  'chat.open': {'id': _nomor, 'chat': _chat, 'after': boleh(_entri), 'limit': boleh(bulat(1, 1000)), 'peek': boleh(yaTidak)},
  'chat.older': {'id': _nomor, 'chat': _chat, 'before': _entri, 'limit': boleh(bulat(1, 1000))},
  'chat.close': {'id': _nomor, 'chat': _chat},
  'prompt': {'id': _nomor, 'chat': _chat, ..._pesanan, 'how': salahSatu(['steer', 'queue']), 'shared': boleh(yaTidak)},
  'chat.continue': {'id': _nomor, 'chat': _chat, 'ref': _ref, 'shared': boleh(yaTidak)},
  'queue.change': {'id': _nomor, 'chat': _chat, 'ref': _ref, 'do': salahSatu(['now', 'remove'])},
  'answer': {'id': _nomor, 'chat': _chat, 'q': id(), 'choice': id(), 'note': boleh(teks(20000)), 'seen': teks(16, 16), 'answers': boleh(daftar(benda({'picked': daftar(bulat(0, 4), 5), 'own': boleh(teks(20000))}), 10))},
  'stop': {'id': _nomor, 'chat': _chat, 'what': salahSatu(['turn', 'job', 'agent', 'wrap']), 'which': boleh(teks(200, 1))},
  'set': {'id': _nomor, 'chat': _chat, 'model': boleh(teks(200, 1)), 'thinking': boleh(salahSatu(tingkatBerpikir)), 'mode': boleh(salahSatu(_modeHp))},
  'limits.set': {'id': _nomor, 'daily': boleh(angka(0, 1000000)), 'chat': boleh(_chat), 'session': boleh(angka(0, 1000000)), 'brake': boleh(yaTidak)},
  'output': {'id': _nomor, 'chat': _chat, 'call': teks(200, 1), 'from': boleh(bulat())},
  'diff': {'id': _nomor, 'chat': _chat, 'path': boleh(_path)},
  'diff.mark': {'id': _nomor, 'chat': _chat, 'ids': daftar(teks(200, 1), 5000), 'on': yaTidak},
  'undo.plan': {'id': _nomor, 'chat': _chat, 'e': _entri},
  'undo': {'id': _nomor, 'chat': _chat, 'e': _entri, 'what': salahSatu(['both', 'files', 'chat']), 'plan': boleh(id())},
  'redo': {'id': _nomor, 'chat': _chat, 'plan': boleh(id())},
  'commit.plan': {'id': _nomor, 'chat': _chat},
  'commit.title': {'id': _nomor, 'chat': _chat, 'paths': daftar(_path, 5000)},
  'commit': {'id': _nomor, 'chat': _chat, 'paths': daftar(_path, 5000), 'message': teks(20000, 1)},
  'chat.name': {'id': _nomor, 'chat': _chat, 'name': teks(200)},
  'chat.archive': {'id': _nomor, 'chat': _chat, 'on': yaTidak},
  'chat.delete': {'id': _nomor, 'chat': _chat},
  'chat.fork': {'id': _nomor, 'chat': _chat, 'e': _entri},
  'chat.compact': {'id': _nomor, 'chat': _chat},
  'image': {'id': _nomor, 'chat': _chat, 'e': boleh(_entri), 'call': boleh(teks(200, 1)), 'i': bulat(0, 100), 'small': boleh(yaTidak), 'from': boleh(bulat())},
  'media': {'id': _nomor, 'chat': _chat, 'kind': salahSatu(['image', 'file', 'link']), 'after': boleh(teks(5000, 1)), 'limit': boleh(bulat(1, 200))},
  'link': {'id': _nomor, 'chat': _chat, 'url': teks(2000, 1), 'open': boleh(yaTidak)},
  'file.read': {'id': _nomor, 'chat': _chat, 'path': _path, 'from': boleh(bulat())},
  'chat.info': {'id': _nomor, 'chat': _chat},
  'chat.prompt': {'id': _nomor, 'chat': _chat, 'text': teks(Batas.teks)},
  'chat.export': {'id': _nomor, 'chat': _chat},
  'agents': {'id': _nomor, 'chat': _chat, 'which': boleh(teks(200, 1))},
  'agent.send': {'id': _nomor, 'chat': _chat, 'which': teks(200, 1), 'text': boleh(teks(20000, 1))},
  'agent.start': {'id': _nomor, 'chat': _chat, 'kind': teks(40, 1), 'task': boleh(teks(20000, 1))},
  'agent.kinds': {'id': _nomor, 'chat': boleh(_chat), 'folder': boleh(_path)},
  'agent.save': {
    'id': _nomor, 'folder': boleh(_path), 'old': boleh(teks(40, 1)), 'name': teks(200, 1), 'about': teks(2000, 1), 'profile': salahSatu(['read', 'full']), 'model': teks(200, 1), //
    'commands': daftar(teks(1000, 1), 50), 'paths': daftar(teks(1000, 1), 50), 'credits': boleh(angka(0, 1000000)), 'minutes': boleh(bulat(1, 1440)), 'text': teks(20000),
  },
  'agent.erase': {'id': _nomor, 'folder': boleh(_path), 'kind': teks(40, 1)},
  'job.log': {'id': _nomor, 'chat': _chat, 'job': bulat(), 'from': boleh(bulat())},
  'undo.file': {'id': _nomor, 'chat': _chat, 'path': _path, 'plan': boleh(id())},
  'test': {'id': _nomor, 'chat': _chat, 'again': boleh(yaTidak)},
  'memory': {
    'id': _nomor, 'chat': _chat, 'do': boleh(salahSatu(['add', 'edit', 'remove'])), 'scope': boleh(salahSatu(['project', 'user'])), //
    'text': boleh(teks(2000)), 'old': boleh(teks(2000)),
  },
  'skills': {'id': _nomor, 'chat': _chat},
  'mcp': {'id': _nomor, 'chat': _chat, 'name': boleh(teks(200, 1)), 'do': boleh(salahSatu(['again', 'off']))},
  'shell': {'id': _nomor, 'chat': _chat, 'command': teks(20000, 1), 'silent': boleh(yaTidak)},
  'chat.mark': {'id': _nomor, 'chat': _chat, 'pin': boleh(yaTidak), 'mute': boleh(yaTidak), 'unread': boleh(yaTidak)},
  'files': {'id': _nomor, 'chat': boleh(_chat), 'folder': boleh(_path), 'q': teks(200)},
  'folders': {'id': _nomor, 'path': boleh(_path), 'q': boleh(teks(200))},
  'models': {'id': _nomor},
  'modes': {'id': _nomor},
  'schedules': {'id': _nomor, 'chat': boleh(_chat)},
  'schedule.save': {
    'id': _nomor, 'sched': boleh(id()), 'name': boleh(teks(200)), 'text': teks(Batas.teks, 1), 'chat': boleh(_chat), 'folder': boleh(_path), //
    'when': _irama,
    'credits': angka(0, 1000000), 'minutes': boleh(angka(0, 1440)), 'perm': salahSatu(['read', 'ask', 'bypass']), 'allow': boleh(daftar(teks(200), 50)), //
    'answer': boleh(angka(0, 1440)), 'late': boleh(salahSatu(['run', 'skip'])), 'branch': boleh(yaTidak), 'model': boleh(teks(200, 1)), 'thinking': boleh(salahSatu(tingkatBerpikir)), //
    'perDay': boleh(angka(0, 1000000)), 'need': boleh(salahSatu(['deny', 'wait'])),
    'check': boleh(benda({'command': teks(2000, 1), 'on': salahSatu(['failed', 'ok', 'changed', 'always']), 'approved': boleh(yaTidak)})), 'only': boleh(yaTidak), 'agent': boleh(teks(40)),
  },
  'schedule.do': {'id': _nomor, 'sched': id(), 'do': salahSatu(['pause', 'resume', 'remove', 'run', 'approve'])},
  'schedule.history': {'id': _nomor, 'sched': id()},
  'schedule.allow': {'id': _nomor, 'sched': id(), 'rule': teks(200, 1)},
  'reminders': {'id': _nomor},
  'reminder.save': {'id': _nomor, 'remind': boleh(id()), 'text': teks(2000, 1), 'chat': boleh(_chat), 'when': _waktu},
  'reminder.remove': {'id': _nomor, 'remind': id()},
  'suggest': {'id': _nomor, 'to': boleh(teks(120, 1))},
  'account': {'id': _nomor},
  'activity': {'id': _nomor, 'folder': boleh(_path)},
  'activity.day': {'id': _nomor, 'day': teks(10, 10), 'folder': boleh(_path)},
  'blob.put': {'id': _nomor, 'sha': _hex64, 'size': bulat(1, Batas.lampiran), 'i': bulat(), 'n': bulat(1), 'data': teks((512 * 1024 / 3).ceil() * 4)},
  'devices': {'id': _nomor},
  'device.remove': {'id': _nomor, 'device': id()},
  'pair.start': {'id': _nomor, 'host': _kunciHost},
  'pair.approve': {'id': _nomor, 'pairing': id(), 'ok': yaTidak},
  'pair.hello': {'id': _nomor, 'v': bulat(1, 1000), 'app': teks(40, 1), 'lang': salahSatu(['id', 'en']), 'name': teks(200), 'commit': _hex64},
  'pair.reveal': {'id': _nomor, 'nonce': _hex64, 'key': teks(300, 1)},
  'pair.same': {'id': _nomor, 'ok': yaTidak},
  'notify': {'id': _nomor, 'kind': salahSatu(['off', 'ntfy', 'apple']), 'token': boleh(teks(500))},
});

// --- isi satu entri --------------------------------------------------------------------------------------------------

const _besar = 1 << 24;
final _balok = Jenis('k', {
  'user': {
    'text': teks(_besar),
    'images': boleh(daftar(benda({'mime': teks(40), 'size': bulat()}), Batas.lampiranSekali)),
    'files': boleh(daftar(benda({'name': teks(200), 'size': bulat()}), Batas.lampiranSekali)),
    'ref': boleh(_ref),
    'device': boleh(teks(80)),
    'job': boleh(benda({'name': teks(200), 'at': bulat()})),
  },
  'text': {'md': teks(_besar)},
  'call': {'call': teks(200), 'title': teks(4000), 'tool': teks(200), 'arg': boleh(teks(20000))},
  'result': {
    'call': teks(200),
    'ok': yaTidak,
    'state': boleh(salahSatu(['denied', 'stopped'])),
    'auto': boleh(yaTidak),
    'why': boleh(teks(20000)),
    'side': boleh(teks(200)),
    'tail': boleh(teks(16384)),
    'more': boleh(yaTidak),
    'ms': boleh(bulat()),
    'diff': boleh(sepasang(bulat(), bulat())),
    'images': boleh(bulat()),
  },
  'thought': {'ms': bulat(), 'atMost': boleh(yaTidak), 'text': boleh(teks(16384))},
  'turn': {
    'ms': bulat(),
    'at': bulat(),
    'models': daftar(teks(200)),
    'auto': yaTidak,
    'requests': bulat(),
    'tokens': bulat(),
    'credits': angka(0),
    'agents': angka(0),
    'settled': yaTidak,
    'aborted': yaTidak,
    'written': boleh(benda({'tokens': bulat(1), 'ms': bulat(1)})),
    'why': boleh(teks(1000)),
    'changed': yaTidak,
    'unsent': boleh(yaTidak),
    'error': boleh(benda({'kind': teks(40), 'text': teks(4000)})),
    'tests': boleh(teks(4000)),
    'job': boleh(teks(200)),
    'refused': boleh(daftar(benda({'what': teks(200), 'rule': boleh(teks(200))}), 20)),
  },
  'tests': {'status': teks(20), 'clean': yaTidak, 'line': teks(4000), 'notes': daftar(teks(2000), 20), 'failed': daftar(teks(500), 200), 'tail': boleh(teks(16384))},
  'undo': {'what': salahSatu(['both', 'files', 'chat']), 'files': bulat(), 'label': boleh(teks(200))},
  'redo': {'what': salahSatu(['both', 'files', 'chat']), 'files': bulat()},
  'compact': {'tokens': bulat()},
  'model': {'from': boleh(teks(200)), 'to': teks(200), 'why': boleh(teks(1000))},
  'news': {'job': bulat(), 'title': teks(500), 'state': teks(20), 'code': kosong(bulat(-1000, 1000)), 'ms': bulat()},
  'note': {'text': teks(4000), 'agents': boleh(daftar(benda({'id': teks(200), 'title': teks(500), 'state': teks(20), 'ms': bulat(), 'credits': angka(0), 'line': boleh(teks(500)), 'by': boleh(teks(20)), 'undo': boleh(_entri)}), 50)), 'ask': boleh(benda({'items': daftar(benda({'q': teks(1000), 'a': daftar(teks(200), 5), 'own': boleh(teks(20000))}), 10), 'said': boleh(teks(20000)), 'none': boleh(yaTidak), 'auto': boleh(yaTidak)}))},
});

/// Jenis isi yang baru ada di layanan lebih baru: kalimatnya ditampilkan bila ada, bukan membuat seluruh entri ditolak.
Object? _isiEntri(Object? v, String di) {
  if (v is Map && v['k'] is String && !_balok.nama.contains(v['k'])) return <String, Object?>{'k': 'note', 'text': v['text'] is String ? v['text'] : ''};
  return _balok(v, di);
}

/// Jenis isi entri yang dikenal app ini.
Iterable<String> get jenisIsi => _balok.nama;

// --- pertanyaan ------------------------------------------------------------------------------------------------------

final _baris = teks(200000);
final _barisKartu = benda({for (final k in kolomBarisKartu) k: boleh(_baris)});
const kolomBarisKartu = ['text', 'dim', 'code', 'md', 'path', 'add', 'del', 'warn'];
Object? _fakta(Object? v, String di) {
  if (v is! List || v.length < 2 || v.length > 3) throw BentukSalah(di, 'harus fakta');
  return [teks(200)(v[0], '$di[0]'), teks(20000)(v[1], '$di[1]'), if (v.length == 3) salahSatu(['warn', 'bad'])(v[2], '$di[2]')];
}

final _pilihan = benda({
  'id': id(),
  'label': teks(2000, 1),
  'detail': boleh(teks(2000)),
  'main': boleh(yaTidak),
  'hold': boleh(yaTidak),
  'note': boleh(benda({'title': teks(500), 'hint': boleh(teks(500)), 'text': boleh(teks(20000)), 'needed': boleh(yaTidak)})),
  'unlock': boleh(yaTidak),
  'stop': boleh(yaTidak),
});
final _kartu = benda({
  'title': teks(2000, 1),
  'tone': boleh(salahSatu(['warn', 'bad'])),
  'body': daftar(_barisKartu, 5000),
  'facts': boleh(daftar(_fakta, 20)),
  'options': daftar(_pilihan, 12),
  'ask': boleh(daftar(benda({'question': teks(1000, 1), 'header': boleh(teks(60)), 'multiple': boleh(yaTidak), 'options': daftar(benda({'label': teks(200, 1), 'detail': boleh(teks(500)), 'recommended': boleh(yaTidak)}), 5)}), 10)),
});
final _tanya = <String, Object>{'q': id(), 'kind': teks(40, 1), 'at': bulat(), 'until': boleh(bulat()), 'card': _kartu};

// --- keadaan hidup ---------------------------------------------------------------------------------------------------

const fase = ['idle', 'starting', 'waiting', 'thinking', 'writing', 'tools', 'tests', 'retrying', 'compacting', 'queued', 'cut'];
final _keadaan = <String, Object>{
  'phase': salahSatu(fase),
  'step': boleh(sepasang(bulat(), bulat())),
  'steps': boleh(daftar(benda({'text': teks(2000), 'state': salahSatu(['todo', 'active', 'done'])}), 200)),
  'since': boleh(bulat()),
  'credits': boleh(angka(0)),
  'model': boleh(teks(200)),
  'why': boleh(teks(1000)),
  'retry': boleh(benda({'until': bulat(), 'attempt': bulat(), 'of': bulat(), 'why': teks(1000)})),
  'place': boleh(bulat(1)),
  'cut': boleh(benda({'at': bulat(), 'why': salahSatu(['restart', 'crash'])})),
  'next': boleh(daftar(benda({'label': teks(200, 1), 'text': teks(200, 1), 'ai': boleh(yaTidak)}), 3)),
};
final _antre = benda({'ref': _ref, 'text': teks(_besar), 'how': salahSatu(['steer', 'queue']), 'device': boleh(teks(80)), 'images': boleh(bulat())});
final _setelan = benda({'model': teks(200), 'thinking': salahSatu(tingkatBerpikir), 'mode': teks(20), 'context': boleh(kosong(angka(0, 1)))});
final _agent = benda({
  'id': teks(200), 'title': teks(500), 'profile': teks(20), 'state': teks(20), 'model': boleh(teks(200)), //
  'ms': bulat(), 'credits': angka(0), 'calls': bulat(), 'last': boleh(teks(2000)), //
  'no': boleh(bulat()), 'back': boleh(yaTidak), 'by': boleh(teks(20)), 'as': boleh(teks(200)),
});
final _latar = benda({'id': bulat(), 'title': teks(500), 'state': teks(20), 'code': kosong(bulat(-1000, 1000)), 'started': bulat(), 'ended': boleh(bulat()), 'tail': boleh(teks(4096))});
final _buka = benda({'call': teks(200), 'title': teks(4000), 'tool': teks(200), 'at': bulat(), 'out': boleh(teks(8192))});
final _barisChat = benda({
  'chat': _chat,
  'title': teks(1000),
  'folder': teks(4096),
  'branch': boleh(teks(500)),
  'state': salahSatu(['waiting', 'running', 'queued', 'cut', 'done', 'terminal']),
  'line': boleh(teks(1000)),
  'at': bulat(),
  'tip': boleh(_entri),
  'unread': boleh(yaTidak),
  'archived': boleh(yaTidak),
  'pinned': boleh(yaTidak),
  'muted': boleh(yaTidak),
  'over': boleh(salahSatu(['ok', 'failed', 'stopped'])),
  'messages': boleh(bulat()),
  'since': boleh(bulat()),
});

// --- dari layanan ----------------------------------------------------------------------------------------------------

final dariServer = Jenis('t', {
  'welcome': {
    're': _nomor, 'v': bulat(1), 'versi': teks(40), 'epoch': id(), 'nama': teks(200), 'device': id(), //
    'lang': salahSatu(['id', 'en']), 'can': daftar(teks(32), 64), 'minApp': teks(40), 'now': bulat(),
  },
  'ok': {'re': _nomor, 'data': boleh(bebas)},
  'error': {
    're': boleh(_nomor), 'chat': boleh(_chat), 'code': id(), 'text': teks(20000), //
    'retry': yaTidak, 'kind': boleh(teks(40)), 'data': boleh(bebas),
  },
  'part': {'re': _nomor, 'i': bulat(), 'n': bulat(1), 'data': teks(_besar)},
  'ping': {},
  'chats': {'rows': daftar(_barisChat), 'more': yaTidak, 'next': boleh(teks(80))},
  'chat.meta': {'row': _barisChat},
  'chat.gone': {'chat': _chat},
  'snapshot': {
    'chat': _chat,
    'tip': kosong(_entri),
    'live': benda({
      ..._keadaan,
      'open': daftar(_buka),
      'text': teks(_besar),
      'thought': boleh(teks(_besar)),
      'question': kosong(benda(_tanya)),
      'queue': daftar(_antre),
      'jobs': daftar(_latar),
      'agents': daftar(_agent),
      'tests': boleh(benda({'command': teks(4000), 'tail': boleh(teks(8192))})),
    }),
    'set': _setelan,
    'terminal': boleh(yaTidak),
    'older': boleh(yaTidak),
  },
  'reset': {'chat': _chat, 'tip': kosong(_entri)},
  'entry': {'chat': _chat, 'e': _entri, 'up': boleh(kosong(_entri)), 'at': bulat(), 'v': daftar(_isiEntri, 1000)},
  'delta': {'chat': _chat, 'k': salahSatu(['text', 'thought', 'output', 'tests']), 'call': boleh(teks(200)), 'add': boleh(teks(_besar)), 'set': boleh(teks(_besar))},
  'step': {
    'chat': _chat, 'call': teks(200), 'do': salahSatu(['start', 'end']), 'title': boleh(teks(4000)), 'tool': boleh(teks(200)), //
    'at': boleh(bulat()), 'ok': boleh(yaTidak), 'side': boleh(teks(200)), 'ms': boleh(bulat()),
  },
  'state': {'chat': _chat, ..._keadaan},
  'set': {'chat': _chat, 'set': _setelan},
  'question': {'chat': _chat, ..._tanya},
  'question.closed': {'chat': _chat, 'q': id(), 'choice': boleh(kosong(id())), 'label': boleh(teks(2000)), 'by': boleh(benda({'device': boleh(id()), 'name': teks(200)}))},
  'prompt.ack': {'re': boleh(_nomor), 'chat': _chat, 'ref': _ref, 'stage': salahSatu(['saved', 'read', 'returned']), 'e': boleh(_entri), 'text': boleh(teks(_besar))},
  'queue': {'chat': _chat, 'items': daftar(_antre)},
  'agent': {'chat': _chat, 'agent': _agent},
  'job': {'chat': _chat, 'job': _latar},
  'tests': {
    'chat': _chat, 'state': salahSatu(['running', 'done']), 'command': boleh(teks(4000)), 'line': boleh(teks(4000)), //
    'status': boleh(teks(20)), 'clean': boleh(yaTidak), 'more': boleh(yaTidak),
  },
  'notice': {'chat': boleh(_chat), 'code': id(), 'text': teks(4000)},
  'account': {'balance': kosong(angka()), 'today': angka(0), 'daily': angka(0), 'at': boleh(bulat()), 'brake': boleh(yaTidak)},
  'bye': {'why': salahSatu(['updating', 'stopping', 'revoked', 'replaced']), 'text': boleh(teks(2000))},
  'pair.ask': {'pairing': id(), 'name': teks(200), 'words': daftar(teks(40), 4)},
  'pair.over': {'pairing': id(), 'ok': yaTidak, 'name': boleh(teks(200)), 'why': boleh(teks(40))},
  'pair.nonce': {'re': _nomor, 'nonce': _hex64, 'nama': teks(200), 'versi': teks(40)},
  'pair.done': {'device': id(), 'name': teks(200)},
});

/// Membaca satu baris dari layanan. Melempar [BentukSalah] atau [FormatException].
Isi bacaServer(String baris) => dariServer(jsonDecode(baris), '');

/// Menulis satu pesan ke layanan. Pesan yang bentuknya salah adalah kesalahan app sendiri, jadi ketahuan saat diuji.
String tulisHp(Isi pesan) {
  assert(() {
    dariHp(pesan, '');
    return true;
  }());
  return jsonEncode(pesan);
}

// --- pandangan bertipe di atas isi pesan. Tidak ada salinan: hanya nama untuk kolomnya. ------------------------------

List<Isi> _benda(Object? v) => (v as List?)?.cast<Isi>() ?? const [];

/// Satu baris daftar chat.
extension type const BarisChat(Isi j) implements Object {
  String get chat => j['chat']! as String;
  String get judul => j['title']! as String;
  String get folder => j['folder']! as String;
  String? get cabang => j['branch'] as String?;
  String get keadaan => j['state']! as String;
  String get baris => j['line'] as String? ?? '';
  int get waktu => j['at']! as int;
  bool get belumDibaca => j['unread'] == true;
  bool get arsip => j['archived'] == true;
  bool get disematkan => j['pinned'] == true;
  bool get bisu => j['muted'] == true;

  /// Cara giliran terakhir berakhir: `ok`, `failed`, `stopped`, atau null kalau servernya tidak tahu.
  String? get akhir => j['over'] as String?;
  int? get sejak => j['since'] as int?;

  /// Entri terakhirnya, tempat seluruh chat bisa disalin.
  String? get ujung => j['tip'] as String?;
  String get namaFolder => namaTerakhir(folder);
}

String namaTerakhir(String path) {
  final s = path.endsWith('/') && path.length > 1 ? path.substring(0, path.length - 1) : path;
  return s == '/' ? s : s.substring(s.lastIndexOf('/') + 1);
}

extension type const Entri(Isi j) implements Object {
  String get e => j['e']! as String;
  String? get induk => j['up'] as String?;
  int get waktu => j['at']! as int;
  List<Balok> get isi => _benda(j['v']).cast<Balok>();
}

/// Satu bagian isi entri; [k] menentukan kolom mana yang ada.
extension type const Balok(Isi j) implements Object {
  String get k => j['k']! as String;
  String get teks => j['text'] as String? ?? '';
  String get md => j['md'] as String? ?? '';
  String get call => j['call'] as String? ?? '';
  String get judul => j['title'] as String? ?? '';
  String get alat => j['tool'] as String? ?? '';
  bool get ok => j['ok'] == true;
  String? get keadaan => j['state'] as String?;
  String? get samping => j['side'] as String?;
  String? get ekor => j['tail'] as String?;
  bool get lagi => j['more'] == true;
  int? get ms => j['ms'] as int?;
  String? get ref => j['ref'] as String?;

  /// Pesan ini dikirim jadwal, bukan diketik.
  ({String nama, int pada})? get jadwal => switch (j['job']) { final Map m => (nama: m['name'] as String, pada: m['at'] as int), _ => null };
  List<int>? get beda => (j['diff'] as List?)?.cast<int>();
  List<({String nama, int ukuran})> get berkas => [for (final f in _benda(j['files'])) (nama: f['name']! as String, ukuran: f['size']! as int)];
  int get jumlahGambar => switch (j['images']) { final List l => l.length, final int n => n, _ => 0 };
}

/// Ringkasan satu giliran (`turn`).
extension type const Ringkasan(Isi j) implements Object {
  int get waktu => j['at']! as int;
  int get ms => j['ms']! as int;
  num get kredit => j['credits']! as num;

  /// Token keluaran dan lama fase menulisnya. Null: tidak ada teksnya, tidak terukur, atau servernya belum mengirimnya.
  ({int token, int ms})? get tulis => switch (j['written']) { {'tokens': final int token, 'ms': final int ms} when token > 0 && ms > 0 => (token: token, ms: ms), _ => null };
  List<String> get model => (j['models']! as List).cast();
  bool get dihentikan => j['aborted'] == true;
  bool get berubah => j['changed'] == true;
  bool get pasti => j['settled'] == true;
  bool get belumDikirim => j['unsent'] == true;

  /// Kenapa Router Pintar memilih model itu, dalam bahasa HP ini.
  String? get alasan => j['why'] as String?;
  ({String jenis, String teks})? get galat => switch (j['error']) { final Map m => (jenis: m['kind'] as String, teks: m['text'] as String), _ => null };
  String? get tes => j['tests'] as String?;

  /// Nama jadwal yang memulai giliran ini.
  String? get jadwal => j['job'] as String?;

  /// Perintah yang ditolak karena tidak ada yang mengizinkan, dan masih bisa diizinkan untuk jalan berikutnya.
  List<String> get bisaDiizinkan => [for (final x in _benda(j['refused'])) ?x['rule'] as String?];
}

extension type const HasilTes(Isi j) implements Object {
  String get status => j['status']! as String;
  bool get bersih => j['clean'] == true;
  String get baris => j['line']! as String;
  List<String> get catatan => (j['notes']! as List).cast();
  List<String> get gagal => (j['failed']! as List).cast();
  String? get ekor => j['tail'] as String?;
}

extension type const Tanya(Isi j) implements Object {
  String get q => j['q']! as String;
  String get jenis => j['kind']! as String;

  /// Lewat dari ini dianggap ditolak dan kerjanya lanjut. Hanya di giliran jadwal.
  int? get sampai => j['until'] as int?;
  Kartu get kartu => Kartu(j['card']! as Isi);
}

extension type const Kartu(Isi j) implements Object {
  String get judul => j['title']! as String;
  String? get nada => j['tone'] as String?;
  List<Isi> get isi => _benda(j['body']);
  List<List<Object?>> get fakta => (j['facts'] as List?)?.cast<List<Object?>>() ?? const [];
  List<Pilihan> get pilihan => _benda(j['options']).cast<Pilihan>();

  /// Pertanyaan agent, hanya di kartu `ask`.
  List<Soal> get soal => _benda(j['ask']).cast<Soal>();
}

extension type const Soal(Isi j) implements Object {
  String get tanya => j['question']! as String;
  String? get judul => j['header'] as String?;
  bool get banyak => j['multiple'] == true;
  List<({String label, String? rincian, bool disarankan})> get pilihan => [for (final o in _benda(j['options'])) (label: o['label']! as String, rincian: o['detail'] as String?, disarankan: o['recommended'] == true)];
}

extension type const Pilihan(Isi j) implements Object {
  String get id => j['id']! as String;
  String get label => j['label']! as String;
  String? get rincian => j['detail'] as String?;
  bool get utama => j['main'] == true;
  bool get tahan => j['hold'] == true;
  bool get sidik => j['unlock'] == true;
  bool get henti => j['stop'] == true;
  ({String judul, String? contoh, String? teks, bool wajib})? get catatan => switch (j['note']) {
        final Map m => (judul: m['title'] as String, contoh: m['hint'] as String?, teks: m['text'] as String?, wajib: m['needed'] == true),
        _ => null,
      };
}

typedef Saran = ({String label, String teks, bool model});

extension type const Hidup(Isi j) implements Object {
  String get fase => j['phase']! as String;
  (int, int)? get langkah => switch (j['step']) { [final int a, final int b] => (a, b), _ => null };
  List<({String teks, String keadaan})> get langkahLangkah => [for (final s in _benda(j['steps'])) (teks: s['text']! as String, keadaan: s['state']! as String)];
  int? get sejak => j['since'] as int?;
  num get kredit => j['credits'] as num? ?? 0;
  String? get model => j['model'] as String?;
  String? get alasan => j['why'] as String?;
  ({int sampai, int ke, int dari, String sebab})? get coba => switch (j['retry']) {
        final Map m => (sampai: m['until'] as int, ke: m['attempt'] as int, dari: m['of'] as int, sebab: m['why'] as String),
        _ => null,
      };
  int? get tempat => j['place'] as int?;
  /// Saran pesan berikutnya; [model] berarti ditulis model, bukan dari keadaan chatnya.
  List<Saran> get saran => [for (final x in _benda(j['next'])) (label: x['label']! as String, teks: x['text']! as String, model: x['ai'] == true)];
  ({int waktu, String sebab})? get putus => switch (j['cut']) { final Map m => (waktu: m['at'] as int, sebab: m['why'] as String), _ => null };
}

extension type const Antre(Isi j) implements Object {
  String get ref => j['ref']! as String;
  String get teks => j['text']! as String;
  bool get menyusul => j['how'] == 'steer';
  int get gambar => (j['images'] as num?)?.toInt() ?? 0;
  String? get perangkat => j['device'] as String?;
}

extension type const Setelan(Isi j) implements Object {
  String get model => j['model']! as String;
  String get berpikir => j['thinking']! as String;
  String get mode => j['mode']! as String;
  num? get konteks => j['context'] as num?;
}

extension type const Subagent(Isi j) implements Object {
  String get id => j['id']! as String;
  String get judul => j['title']! as String;
  String get profil => j['profile']! as String;
  String get keadaan => j['state']! as String;
  int get ms => j['ms']! as int;
  num get kredit => j['credits']! as num;
  int get alat => j['calls']! as int;
  String? get terakhir => j['last'] as String?;

  /// Nomornya di chat ini, sama di semua putarannya.
  int? get no => j['no'] as int?;

  /// Tidak ditunggu agent utama.
  bool get diLatar => j['back'] == true;

  /// Nama subagent buatan sendiri, kalau yang bekerja memang itu.
  String? get sebagai => j['as'] as String?;
  bool get hidup => const {'waiting', 'running', 'closing'}.contains(keadaan);
}

extension type const KerjaLatar(Isi j) implements Object {
  int get id => j['id']! as int;
  String get judul => j['title']! as String;
  String get keadaan => j['state']! as String;
  int? get kode => j['code'] as int?;
  int get mulai => j['started']! as int;
  int? get selesai => j['ended'] as int?;
  String? get ekor => j['tail'] as String?;
  bool get hidup => selesai == null;
}

extension type const Akun(Isi j) implements Object {
  num? get saldo => j['balance'] as num?;
  num get hariIni => j['today']! as num;
  num get batas => j['daily']! as num;

  /// Bertanya saat satu giliran jauh lebih mahal dari biasanya. Null: servernya belum bisa mengaturnya, atau bukan router GripHub.
  bool? get rem => j['brake'] as bool?;
}
