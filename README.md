<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <img src="assets/logo-light.svg" alt="SelectorAddress" height="72">
</picture>

# selectoraddress-js

SDK TypeScript et Web Component `<selector-address>` pour SelectorAddress. Licence MIT.

```sh
docker build --output dist .
```

```html
<script type="module" src="./dist/index.js"></script>
<selector-address api-url="http://localhost:8080" api-key="VOTRE_CLE" profile="CD_NO_DISTRICT"></selector-address>
```

```ts
import { SelectorAddressClient } from "selectoraddress-js";

const client = new SelectorAddressClient({ baseUrl: "http://localhost:8080", apiKey: "VOTRE_CLE" });
const { items } = await client.fetchChildren({ q: "ndjili", profileCode: "CD_NO_DISTRICT" });
await client.submitManualUnit({ parentId: items[0].id, type: "AVENUE", name: "Lulanga" });
```

La clé est visible dans la page : donnez une clé et un quota propres à chaque site.

L'attribut `root-id` fait commencer la sélection sous une unité précise (Kinshasa, par exemple).
Chaque choix émet `selector-address:change`, avec `detail.path` et `detail.unit`.
