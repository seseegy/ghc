/// Rumus LaTeX menjadi pohon yang bisa digambar. Hanya yang biasa dipakai di jawaban: pecahan, akar, pangkat, jumlah,
/// integral, matriks, dan simbol. Yang memuat perintah tak dikenal tidak diterjemahkan sebagian: ia tampil sebagai kode.
library;

sealed class SimpulRumus {
  const SimpulRumus();
}

enum GayaRumus { miring, tegak, tebal }

class TeksRumus extends SimpulRumus {
  const TeksRumus(this.teks, {this.gaya = GayaRumus.tegak, this.jarak = 0, this.besar = false});
  final String teks;
  final GayaRumus gaya;

  /// Ruang di kiri dan kanannya, dalam em.
  final double jarak;

  /// Tanda jumlah dan sejenisnya.
  final bool besar;
}

class BarisRumus extends SimpulRumus {
  const BarisRumus(this.anak);
  final List<SimpulRumus> anak;
}

class PecahanRumus extends SimpulRumus {
  const PecahanRumus(this.atas, this.bawah, {this.garis = true});
  final SimpulRumus atas, bawah;
  final bool garis;
}

class AkarRumus extends SimpulRumus {
  const AkarRumus(this.isi, [this.indeks]);
  final SimpulRumus isi;
  final SimpulRumus? indeks;
}

class NaskahRumus extends SimpulRumus {
  const NaskahRumus(this.dasar, {this.atas, this.bawah, this.tumpuk = false});
  final SimpulRumus dasar;
  final SimpulRumus? atas, bawah;

  /// Batasnya di atas dan di bawah tandanya, bukan di sampingnya.
  final bool tumpuk;
}

class KurungRumus extends SimpulRumus {
  const KurungRumus(this.kiri, this.isi, this.kanan);
  final String kiri, kanan;
  final SimpulRumus isi;
}

class MatriksRumus extends SimpulRumus {
  const MatriksRumus(this.baris, {this.rata = 0});
  final List<List<SimpulRumus>> baris;

  /// 0 tengah, 1 kiri, 2 bergantian kanan lalu kiri (persamaan yang diluruskan di tanda sama dengan).
  final int rata;
}

class JarakRumus extends SimpulRumus {
  const JarakRumus(this.em);
  final double em;
}

class TopiRumus extends SimpulRumus {
  const TopiRumus(this.isi, this.jenis);
  final SimpulRumus isi;

  /// `garis`, `bawah`, `panah`, `topi`, `titik`, `duatitik`, atau `gelombang`.
  final String jenis;
}

const _simbol = {
  'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'delta': 'δ', 'epsilon': 'ε', 'varepsilon': 'ε', 'zeta': 'ζ', 'eta': 'η', 'theta': 'θ', 'vartheta': 'ϑ', 'iota': 'ι', 'kappa': 'κ', 'lambda': 'λ', 'mu': 'μ', 'nu': 'ν', 'xi': 'ξ', 'pi': 'π', 'rho': 'ρ', 'sigma': 'σ', 'tau': 'τ', 'upsilon': 'υ', 'phi': 'φ', 'varphi': 'φ', 'chi': 'χ', 'psi': 'ψ', 'omega': 'ω', //
  'Gamma': 'Γ', 'Delta': 'Δ', 'Theta': 'Θ', 'Lambda': 'Λ', 'Xi': 'Ξ', 'Pi': 'Π', 'Sigma': 'Σ', 'Upsilon': 'Υ', 'Phi': 'Φ', 'Psi': 'Ψ', 'Omega': 'Ω',
  'infty': '∞', 'partial': '∂', 'nabla': '∇', 'forall': '∀', 'exists': '∃', 'nexists': '∄', 'emptyset': '∅', 'varnothing': '∅', 'neg': '¬', 'lnot': '¬', 'angle': '∠', 'triangle': '△', 'prime': '′', 'ldots': '…', 'dots': '…', 'dotsc': '…', 'cdots': '⋯', 'dotsb': '⋯', 'vdots': '⋮', 'ddots': '⋱', 'ell': 'ℓ', 'hbar': 'ℏ', 'Re': 'ℜ', 'Im': 'ℑ', 'aleph': 'ℵ', 'top': '⊤', 'bot': '⊥', 'degree': '°', 'checkmark': '✓', //
  'lfloor': '⌊', 'rfloor': '⌋', 'lceil': '⌈', 'rceil': '⌉', 'langle': '⟨', 'rangle': '⟩', 'lvert': '|', 'rvert': '|', 'vert': '|', 'lVert': '‖', 'rVert': '‖', 'Vert': '‖', 'lbrace': '{', 'rbrace': '}', 'lbrack': '[', 'rbrack': ']', 'backslash': r'\',
};
const _operator = {
  'cdot': '·', 'times': '×', 'div': '÷', 'pm': '±', 'mp': '∓', 'ast': '∗', 'star': '⋆', 'circ': '∘', 'bullet': '•', 'oplus': '⊕', 'ominus': '⊖', 'otimes': '⊗', 'odot': '⊙', 'cup': '∪', 'cap': '∩', 'setminus': '∖', 'wedge': '∧', 'land': '∧', 'vee': '∨', 'lor': '∨', //
  'le': '≤', 'leq': '≤', 'leqslant': '≤', 'ge': '≥', 'geq': '≥', 'geqslant': '≥', 'ne': '≠', 'neq': '≠', 'approx': '≈', 'equiv': '≡', 'cong': '≅', 'sim': '∼', 'simeq': '≃', 'propto': '∝', 'll': '≪', 'gg': '≫', 'in': '∈', 'notin': '∉', 'ni': '∋', 'subset': '⊂', 'subseteq': '⊆', 'supset': '⊃', 'supseteq': '⊇', 'perp': '⊥', 'parallel': '∥', 'mid': '∣', 'nmid': '∤', 'models': '⊨', 'vdash': '⊢', //
  'to': '→', 'rightarrow': '→', 'longrightarrow': '→', 'leftarrow': '←', 'gets': '←', 'leftrightarrow': '↔', 'Rightarrow': '⇒', 'Longrightarrow': '⇒', 'implies': '⇒', 'Leftarrow': '⇐', 'impliedby': '⇐', 'Leftrightarrow': '⇔', 'iff': '⇔', 'mapsto': '↦', 'uparrow': '↑', 'downarrow': '↓', 'coloneqq': '≔', 'bmod': 'mod', 'triangleq': '≜',
};
const _besar = {'sum': '∑', 'prod': '∏', 'coprod': '∐', 'int': '∫', 'iint': '∬', 'iiint': '∭', 'oint': '∮', 'bigcup': '⋃', 'bigcap': '⋂', 'bigoplus': '⨁', 'bigotimes': '⨂', 'bigwedge': '⋀', 'bigvee': '⋁'};
const _fungsi = {'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'det', 'dim', 'ker', 'deg', 'gcd', 'hom', 'arg', 'Pr'};
const _batas = {'lim', 'max', 'min', 'sup', 'inf', 'limsup', 'liminf', 'argmax', 'argmin'};
const _jarak = {',': .17, ':': .22, '>': .22, ';': .28, '!': -.1, ' ': .28, 'quad': 1.0, 'qquad': 2.0, 'thinspace': .17, 'enspace': .5};
const _topi = {'bar': 'garis', 'overline': 'garis', 'underline': 'bawah', 'vec': 'panah', 'overrightarrow': 'panah', 'hat': 'topi', 'widehat': 'topi', 'dot': 'titik', 'ddot': 'duatitik', 'tilde': 'gelombang', 'widetilde': 'gelombang'};
const _diabaikan = {'displaystyle', 'textstyle', 'scriptstyle', 'limits', 'nolimits', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'nonumber', 'notag'};

class _Tak implements Exception {
  const _Tak();
}

/// Null kalau ada yang tidak dikenal atau kurungnya tidak berpasangan.
SimpulRumus? uraikanRumus(String s) {
  if (s.trim().isEmpty || s.length > 4000) return null;
  try {
    final p = _Pengurai(s);
    final x = p.sampai(const {});
    return p.habis ? x : null;
  } on _Tak {
    return null;
  }
}

/// Apakah isi di antara dua tanda `$` memang rumus, bukan harga atau nama variabel shell.
bool sepertiRumus(String s) => RegExp(r'[\\^_=<>+]').hasMatch(s) || RegExp(r'^\(?[A-Za-z]\)?$').hasMatch(s) || RegExp(r'^[A-Za-z]\([A-Za-z](, ?[A-Za-z])*\)$').hasMatch(s) || RegExp(r'^[\dA-Za-z] ?[-*/] ?[\dA-Za-z]$').hasMatch(s) && RegExp('[A-Za-z]').hasMatch(s);

class _Pengurai {
  _Pengurai(this.s);
  final String s;
  int i = 0;
  int _dalam = 0;
  bool get habis => i >= s.length;

  void _spasi() {
    while (!habis && s[i].trim().isEmpty) {
      i++;
    }
  }

  /// Membaca sampai salah satu [henti], yang tidak ikut dibaca: `}`, `]`, `&`, `\\`, `\right`, atau `\end`.
  BarisRumus sampai(Set<String> henti) {
    if (++_dalam > 40) throw const _Tak();
    final out = <SimpulRumus>[];
    while (true) {
      _spasi();
      if (habis) break;
      final c = s[i];
      if (c == '}' || c == '&' || (c == ']' && henti.contains(']'))) {
        if (!henti.contains(c)) throw const _Tak();
        break;
      }
      if (c == r'\' && (s.startsWith(r'\\', i) || _perintah(r'\right') || _perintah(r'\end'))) {
        final apa = s.startsWith(r'\\', i) ? r'\\' : (_perintah(r'\right') ? r'\right' : r'\end');
        if (!henti.contains(apa)) throw const _Tak();
        break;
      }
      if (c == '^' || c == '_' || c == "'") {
        final dasar = out.isEmpty ? const BarisRumus([]) : out.removeLast();
        out.add(_naskah(dasar));
        continue;
      }
      final x = _satu();
      if (x != null) out.add(x);
    }
    _dalam--;
    return BarisRumus(out);
  }

  bool _perintah(String p) => s.startsWith(p, i) && (i + p.length >= s.length || !RegExp('[A-Za-z]').hasMatch(s[i + p.length]));

  SimpulRumus _naskah(SimpulRumus dasar) {
    SimpulRumus? atas, bawah;
    var aksen = 0;
    while (true) {
      _spasi();
      if (habis) break;
      if (s[i] == "'") {
        aksen++;
        i++;
      } else if (s[i] == '^' && atas == null) {
        i++;
        atas = _isian();
      } else if (s[i] == '_' && bawah == null) {
        i++;
        bawah = _isian();
      } else if (s[i] == '^' || s[i] == '_') {
        throw const _Tak();
      } else {
        break;
      }
    }
    if (aksen > 0) atas = BarisRumus([TeksRumus('′' * aksen), ?atas]);
    final tumpuk = switch (dasar) { TeksRumus(:final besar, :final teks) => besar && !const {'∫', '∬', '∭', '∮'}.contains(teks) || _batas.contains(teks), _ => false };
    return NaskahRumus(dasar, atas: atas, bawah: bawah, tumpuk: tumpuk);
  }

  /// Satu isian perintah: `{…}` atau satu tanda.
  SimpulRumus _isian() {
    _spasi();
    if (habis) throw const _Tak();
    if (s[i] == '{') return _kurawal();
    return _satu() ?? (throw const _Tak());
  }

  SimpulRumus _kurawal() {
    i++;
    final x = sampai(const {'}'});
    if (habis) throw const _Tak();
    i++;
    return x;
  }

  /// Isi kurawal apa adanya, untuk teks biasa dan nama lingkungan.
  String _mentah() {
    _spasi();
    if (habis || s[i] != '{') throw const _Tak();
    var n = 0;
    final awal = i + 1;
    for (; i < s.length; i++) {
      if (s[i] == '{') n++;
      if (s[i] == '}' && --n == 0) {
        i++;
        return s.substring(awal, i - 1);
      }
    }
    throw const _Tak();
  }

  SimpulRumus? _satu() {
    final c = s[i];
    if (c == '{') return _kurawal();
    if (c == r'\') return _dariPerintah();
    if (c == r'$' || c == '#' || c == '%') throw const _Tak();
    // Pasangan pengganti di luar bidang dasar tidak dipotong di tengah.
    final n = (c.codeUnitAt(0) & 0xFC00) == 0xD800 && i + 1 < s.length ? 2 : 1;
    final x = s.substring(i, i + n);
    i += n;
    if (x == '~') return const JarakRumus(.28);
    if (RegExp(r'[A-Za-z]').hasMatch(x)) return TeksRumus(x, gaya: GayaRumus.miring);
    if (RegExp(r'\d').hasMatch(x)) {
      final m = RegExp(r'[\d.]*\d').matchAsPrefix(s, i);
      if (m != null) i = m.end;
      return TeksRumus(x + (m?[0] ?? ''));
    }
    if (const {'=', '<', '>', '+', ':', '≤', '≥', '≠', '≈', '→', '×', '·', '∈'}.contains(x)) return TeksRumus(x, jarak: .22);
    if (x == '-') return const TeksRumus('−', jarak: .22);
    if (x == '*') return const TeksRumus('∗', jarak: .22);
    if (x == ',') return const BarisRumus([TeksRumus(','), JarakRumus(.17)]);
    return TeksRumus(x);
  }

  SimpulRumus? _dariPerintah() {
    final m = RegExp(r'\\([A-Za-z]+\*?|.)', dotAll: true).matchAsPrefix(s, i);
    if (m == null) throw const _Tak();
    final p = m[1]!;
    i = m.end;
    if (_jarak[p] case final j?) return JarakRumus(j);
    if (const {'{', '}', '%', r'$', '#', '&', '_'}.contains(p)) return TeksRumus(p);
    if (p == '|') return const TeksRumus('‖');
    if (_simbol[p] case final x?) return TeksRumus(x, gaya: RegExp('[α-ω]').hasMatch(x) ? GayaRumus.miring : GayaRumus.tegak);
    if (_operator[p] case final x?) return TeksRumus(x, jarak: .22);
    if (_besar[p] case final x?) return TeksRumus(x, besar: true, jarak: .08);
    if (_fungsi.contains(p) || _batas.contains(p)) return TeksRumus(p, jarak: .1);
    if (_diabaikan.contains(p)) return null;
    if (_topi[p] case final x?) return TopiRumus(_isian(), x);
    switch (p) {
      case 'frac' || 'dfrac' || 'tfrac' || 'cfrac':
        final a = _isian();
        return PecahanRumus(a, _isian());
      case 'binom' || 'dbinom' || 'tbinom':
        final a = _isian();
        return KurungRumus('(', PecahanRumus(a, _isian(), garis: false), ')');
      case 'sqrt':
        _spasi();
        SimpulRumus? indeks;
        if (!habis && s[i] == '[') {
          i++;
          indeks = sampai(const {']'});
          if (habis) throw const _Tak();
          i++;
        }
        return AkarRumus(_isian(), indeks);
      case 'text' || 'textrm' || 'textit' || 'mbox' || 'textnormal' || 'mathrm' || 'operatorname' || 'operatorname*' || 'mathsf' || 'texttt' || 'mathtt' || 'textsf':
        final x = _mentah();
        if (x.contains(r'\') || x.contains(r'$')) throw const _Tak();
        return TeksRumus(x, jarak: p.startsWith('operatorname') ? .1 : 0);
      case 'mathbf' || 'textbf' || 'boldsymbol' || 'bm':
        final x = _mentah();
        if (x.contains(r'\')) {
          final isi = uraikanRumus(x);
          if (isi == null) throw const _Tak();
          return isi;
        }
        return TeksRumus(x, gaya: GayaRumus.tebal);
      case 'mathbb':
        // Huruf bergaris ganda tidak ada di setiap HP; huruf tebal dibaca sama.
        final x = _mentah();
        if (!RegExp(r'^[A-Za-z\d]+$').hasMatch(x)) throw const _Tak();
        return TeksRumus(x, gaya: GayaRumus.tebal);
      case 'mathcal' || 'mathscr' || 'mathit' || 'mathfrak':
        final x = _mentah();
        if (x.contains(r'\')) throw const _Tak();
        return TeksRumus(x, gaya: GayaRumus.miring);
      case 'not':
        final x = _isian();
        return x is TeksRumus ? TeksRumus('${x.teks}\u0338', jarak: x.jarak) : throw const _Tak();
      case 'pmod':
        return BarisRumus([const JarakRumus(.3), const TeksRumus('(mod '), _isian(), const TeksRumus(')')]);
      case 'left':
        final kiri = _pembatas();
        final isi = sampai(const {r'\right'});
        if (habis) throw const _Tak();
        i += r'\right'.length;
        return KurungRumus(kiri, isi, _pembatas());
      case 'boxed':
        return KurungRumus('[', _isian(), ']');
      case 'begin':
        return _lingkungan(_mentah());
      case 'tag' || 'tag*' || 'label':
        final x = _mentah();
        return p == 'label' ? null : BarisRumus([const JarakRumus(1), TeksRumus('($x)')]);
    }
    throw const _Tak();
  }

  String _pembatas() {
    _spasi();
    if (habis) throw const _Tak();
    if (s[i] == '.') {
      i++;
      return '';
    }
    if (s[i] != r'\') return s[i++];
    final x = _dariPerintah();
    return x is TeksRumus ? x.teks : throw const _Tak();
  }

  SimpulRumus _lingkungan(String nama) {
    final polos = nama.replaceAll('*', '');
    if (polos == 'array') _mentah();
    if (!const {'matrix', 'pmatrix', 'bmatrix', 'Bmatrix', 'vmatrix', 'Vmatrix', 'smallmatrix', 'cases', 'aligned', 'align', 'alignat', 'equation', 'gather', 'gathered', 'split', 'array'}.contains(polos)) throw const _Tak();
    final baris = <List<SimpulRumus>>[[]];
    while (true) {
      baris.last.add(sampai(const {'&', r'\\', r'\end'}));
      if (habis) throw const _Tak();
      if (s[i] == '&') {
        i++;
      } else if (s.startsWith(r'\\', i)) {
        i += 2;
        baris.add([]);
      } else {
        i += r'\end'.length;
        if (_mentah() != nama) throw const _Tak();
        break;
      }
    }
    if (baris.last.every((x) => x is BarisRumus && x.anak.isEmpty)) baris.removeLast();
    if (baris.isEmpty) throw const _Tak();
    final m = MatriksRumus(baris, rata: switch (polos) { 'cases' => 1, 'aligned' || 'align' || 'alignat' || 'split' => 2, _ => 0 });
    return switch (polos) { 'pmatrix' => KurungRumus('(', m, ')'), 'bmatrix' => KurungRumus('[', m, ']'), 'Bmatrix' => KurungRumus('{', m, '}'), 'vmatrix' => KurungRumus('|', m, '|'), 'Vmatrix' => KurungRumus('‖', m, '‖'), 'cases' => KurungRumus('{', m, ''), _ => m };
  }
}
