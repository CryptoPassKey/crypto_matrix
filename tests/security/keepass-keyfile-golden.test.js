'use strict';
/*
 * KeePass XML キーファイル生成（Card Seed V3）のゴールデン固定テスト。
 *
 * 背景: generateKeePassXmlKeyfile は seedNum をそのまま
 * `CRYPTOMATRIX-CARD-SEED-V3:${seedNum}` に埋め込むため、007 と 7 の等価性は
 * 呼び出し側が parseSeedValue で数値化していることに依存している。
 * 数値形式が崩れてもエラーにはならず、別物のキーファイルが静かに生成され、
 * 既存キーファイルを再生成できなくなる（別物生成型の失敗）。
 *
 * このテストは次の3層を固定する。
 *  1. 生成結果そのもの（hexFull / hashHex / XML 全文）のゴールデン値。
 *     シードのみ・パスワード併用（PBKDF2 600000回）・パスキー要素併用・両併用。
 *  2. 数値シードの等価性: parseSeedValue 経由の 007 / 7 / ' 007 ' が同一で、
 *     8 とは異なること。
 *  3. 関数入口での正規化: 生文字列 '007' を直接渡しても 7 と同一になること。
 *     generateKeePassXmlKeyfile の入口で seedNum を parseSeedValue に通す
 *     ことで保証する（parseSeedValue 自体は盤面凍結対象なので触らない。
 *     既存の全呼び出し側は数値化済みの値を渡すため、生成結果は不変）。
 *
 * ゴールデン値は生成式から独立に計算した値であり、失敗時に期待値を
 * 更新して通してはいけない。生成式の変更は既存キーファイルの再生成可否に
 * 直結するため、変更する場合は互換性の判断を先に行うこと。
 */
const path = require('path');
const { loadApp } = require(path.join(__dirname, '..', 'compatibility', 'load-app.js'));

const CONTENTS = path.join(__dirname, '..', '..', 'contents');
const PW = 'keepass-golden-test-pw';

const GOLDEN = {
  SEED7: { hexFull: 'FF7D83B98F0A59373E401FC3F9C48F0AAB41ADB9559BFD3358A62AFB19C9B4A4', hashHex: '5D3B0AD7' },
  SEED8: { hexFull: 'F79FAF57A018134F4745A681B4BB393197D51777BBDC017149705D3EE850E88F', hashHex: '87368041' },
  SEED0: { hexFull: 'A18B1608120FF8C2DB66CF5D49E2D3FEF23A67620C5F8208E43E3CB6BC642ECB', hashHex: '4AF45C4E' },
  SEED7_PW: { hexFull: '32BE9CC48FC8620C17EAC51EC4E4C77F65947CE7C94647BF13CB434F86C9839D', hashHex: '2B62135E' },
  SEED7_PK: { hexFull: 'F7F9BD52A8D240B5BA09C7B4BCAE19640D7CD5EDBA9F297138CF05B8300600D8', hashHex: 'F28E41E2' },
  SEED7_PW_PK: { hexFull: 'B6333433639E4AA6EB4490A443CAF6FD34C2D1B86174FEA8DC5074AE08870365', hashHex: '085BD197' }
};
const GOLDEN_XML_SEED7 = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<KeyFile>\n    <Meta>\n        <Version>2.0</Version>\n        <!-- CryptoMatrix KDF: PBKDF2-SHA256 / 600000 iterations / Card Seed V3 -->\n    </Meta>\n    <Key>\n        <Data Hash=\"5D3B0AD7\">\n            FF7D83B9 8F0A5937 3E401FC3 F9C48F0A\n            AB41ADB9 559BFD33 58A62AFB 19C9B4A4\n        </Data>\n    </Key>\n</KeyFile>\n";

let pass = 0, fail = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ': ' + name + (ok ? '' : (detail ? ' => ' + detail : '')));
  if (ok) pass++; else fail++;
}
function eq(name, a, b) { check(name, a === b, 'got ' + JSON.stringify(a) + ' expected ' + JSON.stringify(b)); }

(async () => {
  const w = await loadApp(CONTENTS);
  const P = w.MatrixCardPreset;
  check('generateKeePassXmlKeyfile exported', typeof P.generateKeePassXmlKeyfile === 'function');
  check('parseSeedValue available', typeof w.parseSeedValue === 'function');
  const gen = opts => P.generateKeePassXmlKeyfile(opts);
  // jsdom の別 realm 対策としてページ側の Uint8Array で作る
  const factor = w.Uint8Array.from({ length: 32 }, (_, i) => i);

  // ===== 1. ゴールデン固定 =====
  const seed7 = await gen({ seedNum: 7 });
  eq('[seed7] hexFull', seed7.hexFull, GOLDEN.SEED7.hexFull);
  eq('[seed7] hashHex', seed7.hashHex, GOLDEN.SEED7.hashHex);
  eq('[seed7] xml exact', seed7.xml, GOLDEN_XML_SEED7);
  eq('[seed7] rawBytes length', seed7.rawBytes.length, 32);

  const seed8 = await gen({ seedNum: 8 });
  eq('[seed8] hexFull', seed8.hexFull, GOLDEN.SEED8.hexFull);
  check('[seed8] differs from seed7', seed8.hexFull !== seed7.hexFull);

  const seed0 = await gen({ seedNum: 0 });
  eq('[seed0] hexFull', seed0.hexFull, GOLDEN.SEED0.hexFull);

  const seed7pw = await gen({ seedNum: 7, password: PW });
  eq('[seed7+pw] hexFull', seed7pw.hexFull, GOLDEN.SEED7_PW.hexFull);
  eq('[seed7+pw] hashHex', seed7pw.hashHex, GOLDEN.SEED7_PW.hashHex);
  check('[seed7+pw] differs from seed only', seed7pw.hexFull !== seed7.hexFull);

  const seed7pk = await gen({ seedNum: 7, passkeyFactor: factor });
  eq('[seed7+pk] hexFull', seed7pk.hexFull, GOLDEN.SEED7_PK.hexFull);
  eq('[seed7+pk] hashHex', seed7pk.hashHex, GOLDEN.SEED7_PK.hashHex);

  const seed7both = await gen({ seedNum: 7, password: PW, passkeyFactor: factor });
  eq('[seed7+pw+pk] hexFull', seed7both.hexFull, GOLDEN.SEED7_PW_PK.hexFull);
  eq('[seed7+pw+pk] hashHex', seed7both.hashHex, GOLDEN.SEED7_PW_PK.hashHex);

  // 空白のみのパスワードは「なし」と同じ（現行仕様の固定）
  const seed7blankPw = await gen({ seedNum: 7, password: '   ' });
  eq('[seed7+blank pw] equals seed only', seed7blankPw.hexFull, GOLDEN.SEED7.hexFull);

  // ===== 2. 数値シードの等価性（呼び出し側の数値化経由） =====
  eq('[parse] 007 -> 7', w.parseSeedValue('007'), 7);
  eq('[parse] 7 -> 7', w.parseSeedValue('7'), 7);
  eq('[parse] " 007 " -> 7', w.parseSeedValue(' 007 '), 7);
  const via007 = await gen({ seedNum: w.parseSeedValue('007') });
  const via7 = await gen({ seedNum: w.parseSeedValue('7') });
  eq('[007 via parse] equals golden seed7', via007.hexFull, GOLDEN.SEED7.hexFull);
  eq('[007 via parse] xml equals 7', via007.xml, via7.xml);

  // ===== 3. 関数入口での正規化 =====
  const raw007 = await gen({ seedNum: '007' });
  eq('[raw "007"] equals golden seed7', raw007.hexFull, GOLDEN.SEED7.hexFull);
  const raw7 = await gen({ seedNum: '7' });
  eq('[raw "7"] equals golden seed7', raw7.hexFull, GOLDEN.SEED7.hexFull);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
