/// Nempel: duduk di ujung rel, berubah bentuk menurut yang sedang dikerjakan, dan bisa diketuk.
///
/// Yang meminta gambar baru hanya perpindahan (di bawah satu detik) dan cincin. Selebihnya ia diam, atau berganti gambar
/// dengan jam yang jarang. Geraknya melukis ulang kotaknya sendiri tanpa membangun ulang widget apa pun.
library;

import 'dart:async';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'nempel_bentuk.dart';
import 'nempel_data.dart';
import 'nempel_gerak.dart';
import 'rupa.dart';

enum SikapNempel {
  tenang,

  /// Ada kerjaan, tanpa tahu langkahnya: data masuk di antara kutubnya.
  bekerja,

  /// Menunggu jawaban model: seperti [bekerja], lalu cincin bila lama.
  menunggu,

  /// Menunggu yang lamanya tidak diketahui.
  berputar,
  berpikir,
  mencari,
  membaca,
  menulis,
  menjalankan,
  antre,

  /// Centang sebentar, lalu tenang.
  selesai,
  bertanya,
  putus;

  String? get _bentuk => switch (this) {
        berpikir => 'awan',
        mencari => 'pembesar',
        membaca => 'kertas',
        menulis => 'pensil',
        menjalankan => 'gir',
        antre => 'jam',
        selesai => 'centang',
        putus => 'colokan',
        berputar => null,
        tenang || bekerja || menunggu || bertanya => 'nempel',
      };

  CatNempel get _cat => switch (this) { bertanya => CatNempel.tanya, putus => CatNempel.padam, _ => CatNempel.biasa };

  /// Tidak menunggu giliran: pengguna harus melihatnya sekarang.
  bool get _penting => const {tenang, selesai, bertanya, putus}.contains(this);
}

/// Bentuk yang dituju; tanpa nama berarti cincin.
typedef _Tuju = ({String? bentuk, CatNempel cat});

enum _Babak { diam, lahir, cair, keCincin, cincin, dariCincin }

abstract final class AturNempel {
  /// Keadaan harus bertahan selama ini sebelum bentuknya diikuti; langkah agent sering kurang dari satu detik.
  static const bertahan = Duration(milliseconds: 700);

  /// Setiap bentuk tampil paling sedikit selama ini.
  static const tampil = Duration(milliseconds: 1500);
  static const sebelumCincin = Duration(seconds: 3), centang = Duration(milliseconds: 1200), mainan = Duration(milliseconds: 1600);

  /// Setelah ini cincinnya melambat, supaya menunggu lama tidak memakan baterai.
  static const cincinHalus = Duration(seconds: 20), cincinPelan = Duration(milliseconds: 125);
  static const putaran = Duration(milliseconds: 1400);
  static const mainanNempel = ['hati', 'hantu', 'roket', 'kucing'];
}

/// Badan sama di semua gambar yang duduk; hanya mata, mulut, dan kutubnya yang berganti.
const _kedip = ['..............', '..............', '..............', '..TTT....TTT..', '..TTT....TTT..', '..223....567..', '..2234455667..', '..2234455667..', '..2PP4455PP7..', '..3344PP6778..', '...44556677...', '...FF...FF....'];
const _tanya = ['..............', '..............', '..............', '..TTT....TTT..', '..TTT....TTT..', '..223....567..', '..2234455667..', '..2WW4455WW7..', '..2WP4556PW7..', '..3344556778..', '...44556677...', '...FF...FF....'];

/// Data masuk di antara kutub, dari urutan gerak Nempel di terminal.
const _tangkap = [2, 3, 4, 5, 15, 16, 17, 18];
const _gantiTangkap = Duration(milliseconds: 130), _ayun = Duration(milliseconds: 520);

class Nempel extends StatefulWidget {
  const Nempel({super.key, required this.sikap, this.besar = false, this.ketuk = true});
  final SikapNempel sikap;
  final bool besar;

  /// Bisa diketuk untuk dimainkan.
  final bool ketuk;

  Size get ukuran => besar ? const Size(168, 144) : const Size(56, 48);

  @override
  State<Nempel> createState() => NempelState();
}

class _Lukis extends ChangeNotifier {
  void lagi() => notifyListeners();
}

class NempelState extends State<Nempel> with TickerProviderStateMixin {
  static final _acak = Random();
  static String? _mainanLalu;

  late final _lompat = AnimationController(vsync: this);
  late final Ticker _detak = createTicker(_maju);
  final _lukis = _Lukis();
  final _gambar = GambarNempel();
  final _siap = <_Tuju, BentukSiap>{};
  late Int32List _pita;
  late bool _gelap;
  late int _warnaTanya;
  bool _diam = false, _terlihat = true, _mulai = false;

  _Babak _babak = _Babak.diam;
  late _Tuju _kini, _ke, _ingin;
  Duration _saat = Duration.zero, _awal = Duration.zero, _cincinSejak = Duration.zero;
  double _putar = 0, _tinggi = 0, _t = 0;
  bool _stabil = true, _cukup = true;

  /// Bentuk mainan yang sedang tampil atau menunggu giliran.
  String? _mainan;
  Timer? _jamStabil, _jamCukup, _jamCincin, _jamMain, _jamDiam;
  int _langkah = 0;
  bool _berkedip = false, _naik = false;

  /// Berapa kali bentuknya berganti, untuk uji.
  @visibleForTesting
  int pergantian = 0;
  @visibleForTesting
  String? get tampak => _babak == _Babak.diam ? _kini.bentuk ?? 'cincin' : (_babak == _Babak.cincin ? 'cincin' : null);
  @visibleForTesting
  int gambarDiminta = 0;

  _Tuju _tuju(SikapNempel s) => (bentuk: s == SikapNempel.selesai && !_mulai ? 'nempel' : s._bentuk, cat: s._cat);
  BentukSiap _bentuk(_Tuju t) => _siap[t] ??= BentukSiap(t.bentuk ?? 'nempel', _gelap, t.cat, _warnaTanya);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final w = context.w;
    if (!_mulai || w.gelap != _gelap) {
      _gelap = w.gelap;
      _warnaTanya = w.tanya.toARGB32();
      _siap.clear();
      _pita = pitaCincin(_gelap);
    }
    _diam = context.diam;
    _terlihat = TickerMode.valuesOf(context).enabled;
    if (!_mulai) {
      _ingin = _kini = _ke = _tuju(widget.sikap);
      _mulai = true;
      _setelahSikap();
      if (_kini.bentuk == null) {
        _mulaiBabak(_Babak.cincin);
      } else if (widget.besar && !_diam && _kini == _tuju(SikapNempel.tenang)) {
        _mulaiBabak(_Babak.lahir);
      }
    } else if (_diam && _babak != _Babak.diam) {
      _tiba(_babak == _Babak.cincin ? _kini : _ke);
    }
    _hidupkan();
  }

  @override
  void didUpdateWidget(Nempel lama) {
    super.didUpdateWidget(lama);
    if (lama.sikap == widget.sikap) return;
    // Setelannya bisa berganti di pembaruan yang sama, dan baru sampai ke didChangeDependencies sesudah ini.
    _diam = Rupa.baca(context).diam;
    _jamStabil?.cancel();
    _jamCincin?.cancel();
    _ingin = _tuju(widget.sikap);
    if (widget.sikap._penting) {
      _stabil = true;
      if (widget.sikap != SikapNempel.tenang) _selesaiMain();
    } else {
      _stabil = false;
      _jamStabil = Timer(AturNempel.bertahan, () {
        _stabil = true;
        _timbang();
      });
    }
    _setelahSikap();
    // Badannya sama, hanya sikapnya yang berganti: cukup melompat di tempat.
    if (_babak == _Babak.diam && _kini.bentuk == 'nempel' && _ingin.bentuk == 'nempel' && _mainan == null) {
      _kini = _ke = _ingin;
      _lompatkan(switch (widget.sikap) { SikapNempel.bertanya => 7, SikapNempel.tenang => 12, _ => 5 });
      _lukis.lagi();
    }
    _timbang();
    _hidupkan();
  }

  void _setelahSikap() {
    if (widget.sikap == SikapNempel.menunggu) {
      _jamCincin = Timer(AturNempel.sebelumCincin, () {
        _ingin = (bentuk: null, cat: CatNempel.biasa);
        _stabil = _cukup = true;
        _timbang();
      });
    }
  }

  /// Pergi ke bentuk yang diinginkan bila sudah waktunya.
  void _timbang() {
    if (!mounted || _mainan != null) return;
    final penting = widget.sikap._penting;
    if (_babak == _Babak.diam || _babak == _Babak.cincin) {
      if (_ingin != _kini && (penting || (_stabil && _cukup))) _pergi(_ingin);
    } else if (_babak == _Babak.cair && _t < LamaNempel.genangan && _ingin != _ke && (penting || _stabil)) {
      _ke = _ingin.bentuk == null ? _ke : _ingin;
    }
  }

  void _pergi(_Tuju x) {
    pergantian++;
    _ke = x;
    if (_diam) return _tiba(x);
    _mulaiBabak(_kini.bentuk == null ? _Babak.dariCincin : (x.bentuk == null ? _Babak.keCincin : _Babak.cair));
  }

  void _mulaiBabak(_Babak b) {
    _babak = b;
    _t = 0;
    _jamDiam?.cancel();
    if (_diam) return;
    if (!_detak.isActive) {
      _saat = Duration.zero;
      unawaited(_detak.start());
    }
    _awal = _saat;
    if (b == _Babak.cincin) _cincinSejak = _saat;
    _hitung();
  }

  void _maju(Duration e) {
    final lewat = e - _saat;
    _saat = e;
    gambarDiminta++;
    final lama = switch (_babak) {
      _Babak.lahir => LamaNempel.lahir,
      _Babak.cair => LamaNempel.cair,
      _Babak.keCincin => LamaNempel.masuk,
      _Babak.dariCincin => LamaNempel.keluar,
      _Babak.cincin || _Babak.diam => null,
    };
    if (_babak != _Babak.lahir && _babak != _Babak.cair) _putar += lewat.inMicroseconds / AturNempel.putaran.inMicroseconds;
    if (lama != null) {
      _t = (e - _awal).inMicroseconds / lama.inMicroseconds;
      if (_t >= 1) return _tiba(_babak == _Babak.lahir ? _kini : _ke);
    } else if (_babak == _Babak.cincin && e - _cincinSejak >= AturNempel.cincinHalus) {
      _detak.stop();
      _hidupkan();
    }
    _hitung();
  }

  void _hitung() {
    switch (_babak) {
      case _Babak.lahir:
        _gambar.lahir(_bentuk(_kini), _t);
      case _Babak.cair:
        _gambar.cair(_bentuk(_kini), _bentuk(_ke), _t);
      case _Babak.keCincin:
        _gambar.keCincin(_bentuk(_kini), _pita, _t, _putar);
      case _Babak.cincin:
        _gambar.keCincin(_bentuk(_ke), _pita, 1, _putar);
      case _Babak.dariCincin:
        _gambar.dariCincin(_bentuk(_ke), _pita, _t, _putar);
      case _Babak.diam:
    }
    _lukis.lagi();
  }

  void _tiba(_Tuju x) {
    _kini = _ke = x;
    _babak = _Babak.diam;
    if (_detak.isActive) _detak.stop();
    if (x.bentuk == null) _mulaiBabak(_Babak.cincin);
    _cukup = false;
    _jamCukup?.cancel();
    _jamCukup = Timer(AturNempel.tampil, () {
      _cukup = true;
      _timbang();
    });
    if (_mainan case final m?) {
      if (x.bentuk == m) {
        _jamMain?.cancel();
        _jamMain = Timer(AturNempel.mainan, () {
          _mainan = null;
          if (_ingin != _kini) _pergi(_ingin);
          _hidupkan();
        });
      } else {
        _pergi((bentuk: m, cat: CatNempel.biasa));
      }
    } else if (x.bentuk == 'centang') {
      _jamMain?.cancel();
      _jamMain = Timer(AturNempel.centang, () {
        if (widget.sikap != SikapNempel.selesai) return;
        _ingin = _tuju(SikapNempel.tenang);
        _timbang();
      });
    } else {
      _timbang();
    }
    _hidupkan();
    _lukis.lagi();
  }

  void _selesaiMain() {
    _mainan = null;
    _jamMain?.cancel();
  }

  void _lompatkan(double tinggi) {
    if (_diam) return;
    _tinggi = tinggi;
    _lompat
      ..duration = const Duration(milliseconds: 260)
      ..forward(from: 0);
  }

  void _diketuk() {
    unawaited(HapticFeedback.lightImpact());
    if (widget.sikap == SikapNempel.bertanya || widget.sikap == SikapNempel.putus) return _lompatkan(9);
    final pilihan = [for (final m in AturNempel.mainanNempel) if (m != _mainanLalu) m];
    _mainan = _mainanLalu = pilihan[_acak.nextInt(pilihan.length)];
    _jamMain?.cancel();
    final x = (bentuk: _mainan, cat: CatNempel.biasa);
    if (_babak == _Babak.diam || _babak == _Babak.cincin) {
      _pergi(x);
    } else if (_babak == _Babak.cair && _t < LamaNempel.genangan) {
      _ke = x;
    }
  }

  /// Gerak kecil saat bentuknya diam, dengan jam yang jarang, dan hanya bila terlihat.
  void _hidupkan() {
    _jamDiam?.cancel();
    _berkedip = _naik = false;
    if (_diam || !_terlihat) return;
    if (_babak == _Babak.cincin && !_detak.isActive) {
      _jamDiam = Timer.periodic(AturNempel.cincinPelan, (_) {
        _putar += AturNempel.cincinPelan.inMicroseconds / AturNempel.putaran.inMicroseconds;
        _hitung();
      });
      return;
    }
    if (_babak != _Babak.diam || _kini.cat != CatNempel.biasa) return;
    if (_kini.bentuk != 'nempel') {
      // Bekerja: naik turun setengah piksel, dua kali sedetik.
      _jamDiam = Timer.periodic(_ayun, (_) {
        _naik = !_naik;
        _lukis.lagi();
      });
    } else if (widget.sikap == SikapNempel.tenang || widget.sikap == SikapNempel.selesai) {
      _jamDiam = Timer(Duration(milliseconds: 4000 + _acak.nextInt(3000)), () {
        _berkedip = true;
        _lukis.lagi();
        _jamDiam = Timer(const Duration(milliseconds: 140), () {
          _hidupkan();
          _lukis.lagi();
        });
      });
    } else {
      _jamDiam = Timer.periodic(_gantiTangkap, (_) {
        _langkah++;
        _lukis.lagi();
      });
    }
  }

  @override
  void dispose() {
    for (final j in [_jamStabil, _jamCukup, _jamCincin, _jamMain, _jamDiam]) {
      j?.cancel();
    }
    _lompat.dispose();
    _detak.dispose();
    _lukis.dispose();
    super.dispose();
  }

  /// Gambar saat diam: dilukis per deret dengan tepi tajam, tanpa hitungan gerak.
  List<String> get _piksel {
    if (_kini.bentuk != 'nempel') return bentukNempel[_kini.bentuk]!;
    if (_kini.cat == CatNempel.tanya) return _tanya;
    final sibuk = widget.sikap != SikapNempel.tenang && widget.sikap != SikapNempel.selesai && _mainan == null;
    if (sibuk) return gambarNempel[_tangkap[_langkah % _tangkap.length]];
    return _berkedip ? _kedip : bentukNempel['nempel']!;
  }

  @override
  Widget build(BuildContext context) {
    final gambar = ExcludeSemantics(
      child: RepaintBoundary(child: CustomPaint(size: widget.ukuran, painter: _PelukisNempel(this, _gelap))),
    );
    // Hanya ketukan yang diambil. Usapan diteruskan ke daftar di belakangnya, karena kotak ini tidak menghalangi.
    return widget.ketuk ? GestureDetector(behavior: HitTestBehavior.translucent, excludeFromSemantics: true, onTap: _diketuk, child: gambar) : gambar;
  }
}

class _PelukisNempel extends CustomPainter {
  _PelukisNempel(this.n, this.gelap) : super(repaint: Listenable.merge([n._lukis, n._lompat]));
  final NempelState n;
  final bool gelap;
  static final _cap = CapNempel();
  static final _cat = Paint();

  @override
  bool hitTest(Offset position) => false;

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / 14;
    final naik = (n._lompat.isAnimating ? sin(pi * n._lompat.value) * n._tinggi : 0.0) + (n._naik ? s / 2 : 0);
    if (naik != 0) {
      canvas.save();
      canvas.translate(0, -naik);
    }
    if (n._babak == _Babak.diam && n._kini.bentuk != null) {
      _deret(canvas, s, naik != 0);
    } else {
      if (n._diam) n._gambar.keCincin(n._bentuk(n._ke), n._pita, 1, 0);
      _cap.lukis(canvas, n._gambar, s);
    }
    if (naik != 0) canvas.restore();
  }

  void _deret(Canvas canvas, double s, bool halus) {
    final piksel = n._piksel, cat = n._kini.cat;
    _cat.isAntiAlias = halus;
    for (var y = 0; y < piksel.length; y++) {
      final baris = piksel[y];
      for (var x = 0; x < baris.length;) {
        final k = baris[x];
        var banyak = 1;
        while (x + banyak < baris.length && baris[x + banyak] == k) {
          banyak++;
        }
        if (k != '.') {
          _cat.color = Color(warnaNempel(k, gelap, cat, n._warnaTanya));
          // Sedikit bertumpuk supaya tidak ada celah di layar yang kerapatannya tidak bulat.
          canvas.drawRect(Rect.fromLTWH(x * s, y * s, banyak * s + .6, s + .6), _cat);
        }
        x += banyak;
      }
    }
  }

  @override
  bool shouldRepaint(_PelukisNempel l) => l.gelap != gelap || l.n != n;
}
