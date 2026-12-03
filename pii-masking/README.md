# PII Masking

TypeScript で書かれた、日本向け PII マスキングライブラリです。Node.js と
モダンブラウザの両方で利用でき、実行時の外部依存はありません。

## 対象

- メールアドレス
- 日本の電話番号（携帯電話、固定電話、`+81`、全角数字を含む）
- 郵便番号
- マイナンバー（チェックディジット検証あり）
- クレジットカード番号（Luhn 検証あり）
- 法人番号（チェックディジット検証あり）
- 運転免許証番号
- 在留カード番号
- 日本の旅券番号
- 生年月日
- IPv4 アドレス

氏名・住所は文脈なしに十分な精度で判定できないため、対象外です。

## 使い方

```ts
import { detectPII, maskPII, maskPIIObject } from "@nissy-dev/pii-masking";

maskPII("TEL: 03-1234-5678");
// => "TEL: [MASKED]"

maskPII("Mail: user@example.jp", {
  replacement: (match) => `[${match.kind}]`,
});
// => "Mail: [email]"

maskPIIObject({
  email: "user@example.jp",
  contacts: ["03-1234-5678"],
});
// => { email: "[MASKED]", contacts: ["[MASKED]"] }

detectPII("〒100-0001");
// => [{ kind: "postalCode", value: "〒100-0001", start: 0, end: 9 }]
```

`kinds` で検出対象を絞れます。

```ts
maskPII("Mail: user@example.jp / TEL: 090-1234-5678", {
  kinds: ["phone"],
});
// => "Mail: user@example.jp / TEL: [MASKED]"
```

誤検知を抑えた `highConfidence` と、すべての形式を対象にする
`extended` のプロファイルも利用できます。`kinds` と `profile` を同時に
指定した場合は `kinds` が優先されます。

```ts
maskPII("Mail: user@example.jp / Date: 1990-01-02", {
  profile: "highConfidence",
});
// => "Mail: [MASKED] / Date: 1990-01-02"
```

`maskPIIObject` は文字列値を再帰的にマスクし、配列も処理します。
入力オブジェクトを変更せず、新しい構造を返します。循環参照も保持し、
`Date` などの非プレーンオブジェクトはそのまま保持されます。
通常のオブジェクトと `Object.create(null)` で作成した辞書では、列挙可能な
自身のプロパティ（シンボルキーを含む）が対象です。配列の空スロットも保持します。

## 開発

```sh
pnpm install
pnpm check
```

## 検出上の注意

PII の検出は入力に含まれる見つかった文字列を置換します。マイナンバーと
クレジットカード番号にはチェックサム検証を行いますが、電話番号や
メールアドレスは形式による検出です。正規表現だけで完全な PII 検出を保証
することはできません。
