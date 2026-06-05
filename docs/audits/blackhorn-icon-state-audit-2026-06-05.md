# BLACKHORN Icon State Audit - 2026-06-05

Escopo: auditar a lógica de ícones do BLACKHORN no macOS, com foco em Dock aberto/fechado, janela, menu bar/tray, tema claro/escuro e compatibilidade visual com macOS Tahoe.

## Resumo Executivo

O problema não vem de CSS, vibrancy, transparência da janela ou tema visual do frontend. A causa está em duas fontes diferentes de ícone:

1. `src-tauri/icons/icon.icns` é o ícone do bundle (`CFBundleIconFile`) usado pelo Dock quando o app está fechado ou quando o macOS resolve o ícone pelo bundle.
2. `src-tauri/src/dock_icon.rs` chama `NSApplication.setApplicationIconImage(...)` em runtime, trocando o ícone do Dock enquanto o app está aberto.

Por isso o ícone muda visualmente sem troca manual de tema: quando o app está aberto, o runtime aplica `dock-dark.png` ou `dock-light.png`; quando o app fecha, essa substituição deixa de existir e o Dock volta para `icon.icns`.

O problema do tray/menu bar é separado: o app usa o ícone padrão da janela/bundle como `template icon`. No macOS, template icon deve ser uma máscara monocromática transparente. Como o asset atual tem fundo preenchido, o sistema pinta a área opaca inteira e o resultado vira um quadrado branco.

## Evidências

### Bundle fechado

Arquivo:

- `src-tauri/tauri.conf.json`

Evidência:

```json
"bundle": {
  "icon": [
    "icons/32x32.png",
    "icons/128x128.png",
    "icons/128x128@2x.png",
    "icons/icon.icns",
    "icons/icon.ico"
  ]
}
```

No app instalado:

```text
CFBundleIconFile = icon.icns
CFBundleDisplayName = Blackhorn
CFBundleShortVersionString = 0.1.5
```

Esse é o ícone usado quando o app está fechado. A prévia extraída de `/Applications/BLACKHORN.app/Contents/Resources/icon.icns` mostra fundo branco e logo preto.

### Dock aberto

Arquivo:

- `src-tauri/src/dock_icon.rs`

Evidência:

```rust
let icon = if is_dark {
    include_bytes!("../icons/dock-dark.png").as_slice()
} else {
    include_bytes!("../icons/dock-light.png").as_slice()
};

if let Some(app_icon) = NSImage::initWithData(NSImage::alloc(), &data) {
    unsafe { app.setApplicationIconImage(Some(&app_icon)) };
}
```

Esse código troca o ícone do Dock somente enquanto o processo está vivo. Ele não altera o `icon.icns` do bundle e não pode controlar o ícone do app depois que o processo encerra.

### Decisão de tema

Arquivo:

- `src-tauri/src/dock_icon.rs`

Evidência:

```rust
std::process::Command::new("/usr/bin/defaults")
    .args(["read", "-g", "AppleInterfaceStyle"])
```

O app lê a aparência global do macOS. Se retornar `Dark`, aplica `dock-dark.png`; se falhar ou não retornar `Dark`, aplica `dock-light.png`.

Essa lógica explica a diferença entre aberto/fechado, mas não é uma solução completa para ícone dinâmico de app no Dock, porque o bundle fechado continua sendo estático.

### Tray/menu bar

Arquivo:

- `src-tauri/src/lib.rs`

Evidência:

```rust
let tray_icon = app.default_window_icon().cloned().unwrap_or_else(|| {
    Image::from_bytes(include_bytes!("../icons/32x32.png")).expect("valid tray icon")
});

TrayIconBuilder::with_id("orbit-tray")
    .icon(tray_icon)
    .icon_as_template(true)
```

Problema: `app.default_window_icon()` vem do ícone do app/bundle, que tem fundo preenchido. Em `icon_as_template(true)`, o macOS usa o alpha do PNG como máscara e pinta os pixels opacos com a cor do menu bar. Como o fundo também é opaco, o resultado vira um quadrado branco.

## Achados

| ID | Severidade | Área | Arquivo | Problema | Impacto | Decisão |
|---|---|---|---|---|---|---|
| ICON-001 | P1_ALTO | Dock/macOS | `src-tauri/src/dock_icon.rs`, `src-tauri/icons/icon.icns` | Ícone aberto é aplicado em runtime e difere do ícone estático do bundle. | O Dock muda de grafite/branco para branco/preto quando o app fecha, sem troca de tema. | Corrigir usando uma única fonte de verdade para o ícone do Dock. |
| ICON-002 | P1_ALTO | Tray/macOS | `src-tauri/src/lib.rs` | Tray usa ícone de app com fundo preenchido como template icon. | Menu bar mostra um quadrado branco em vez do logo. | Corrigir com asset dedicado `tray-template.png`, transparente, monocromático, sem fundo. |
| ICON-003 | P2_MEDIO | Tema/macOS | `src-tauri/src/dock_icon.rs` | Aparência é consultada por `defaults read`, não por notificação nativa de aparência efetiva. | Funciona, mas é polling e só afeta runtime. Pode divergir de variações futuras do macOS. | Se mantiver ícone dinâmico, migrar para leitura/notificação AppKit. |
| ICON-004 | P2_MEDIO | Build/assets | `src-tauri/icons/*` | `icon.icns`, `dock-dark.png`, `dock-light.png` e tray não têm contrato único documentado. | Futuras alterações podem voltar a criar divergência entre aberto/fechado/tray. | Documentar contrato e adicionar gate estático no audit. |

## O Que Não É A Causa

- CSS do frontend: não controla Dock nem menu bar.
- `window-vibrancy`: afeta janela, não ícone do Dock.
- `transparent: true`: afeta janela, não `CFBundleIconFile`.
- Estado da janela minimizada/focada: não troca `icon.icns`.
- `hiddenTitle`, título da janela ou tema da UI: não controlam tray/Dock.

## Limitação Importante do macOS

O `NSApplication.setApplicationIconImage(...)` só altera o ícone da aplicação enquanto o processo está aberto. Quando o app fecha, o Dock/Finder volta a resolver o ícone pelo bundle (`CFBundleIconFile = icon.icns`).

Referência primária: a documentação da Apple para `NSApplication.applicationIconImage` descreve esse uso como alteração temporária do ícone no Dock tile e informa que definir `nil` restaura o ícone original do app.

Assim, não existe consistência aberto/fechado se o app usa:

- `icon.icns` claro no bundle;
- `dock-dark.png` escuro em runtime.

Para consistência visual, o ícone do Dock precisa ter uma fonte principal única.

## Solução Recomendada

### Caminho recomendado

1. Remover a troca dinâmica do ícone do Dock em runtime ou torná-la explicitamente desativada.
2. Usar `icon.icns` como fonte única para aberto, fechado e minimizado.
3. Escolher um estilo estático para o app icon:
   - grafite + logo branco, mais alinhado aos apps escuros do Dock no macOS atual;
   - ou branco puro + logo preto, se a prioridade for o contraste no modo claro.
4. Corrigir o tray com asset dedicado:
   - `src-tauri/icons/tray-template.png`;
   - fundo transparente;
   - desenho monocromático;
   - dimensões pequenas/retina adequadas;
   - manter `icon_as_template(true)`.

Referência primária: a API de tray do Tauri v2 define `iconAsTemplate`/`setIconAsTemplate` como comportamento específico do macOS. Para esse modo, o asset precisa funcionar como máscara, não como ícone completo com fundo.

### Caminho alternativo

Manter o Dock dinâmico, mas alinhar o bundle ao tema escuro atual. Isso resolve o problema no macOS em modo escuro, mas não resolve de forma universal quando o usuário fecha o app em modo claro, porque `icon.icns` continua estático.

## Correção Aplicada

Implementada no Ciclo AY:

- removido o override runtime do Dock (`NSApplication.setApplicationIconImage`) para eliminar a divergência aberto/fechado;
- removido `src-tauri/src/dock_icon.rs`;
- removidas dependências ObjC diretas que eram usadas apenas pelo override de Dock;
- regenerado `src-tauri/icons/icon.icns` a partir do ícone grafite com logo branco;
- regenerados `32x32.png`, `128x128.png` e `128x128@2x.png` a partir da mesma fonte;
- criado `src-tauri/icons/tray-template.png`, transparente e monocromático;
- `src-tauri/src/lib.rs` passou a usar `tray-template.png` no tray com `icon_as_template(true)`;
- `scripts/audit-guides.mjs` passou a bloquear regressões para `default_window_icon()` como template mask e para override runtime do Dock.

Trade-off aceito: o Dock deixa de alternar app icon por tema em runtime. Isso é intencional porque o bundle fechado é estático no fluxo Tauri/ICNS atual; manter alternância em runtime recria a divergência observada.

## Validação Necessária Após Correção

1. App fechado no Dock: ícone igual ao app aberto.
2. App aberto no Dock: sem troca visual inesperada.
3. Alternar tema claro/escuro: se o Dock dinâmico for removido, o ícone não deve mudar.
4. Tray/menu bar em modo escuro: logo visível, sem quadrado branco.
5. Tray/menu bar em modo claro: logo visível, sem quadrado preto/branco preenchido.
6. Build Tauri: `npm run app:build`.
7. Validações: `npm run audit:guides`, `npm run audit:repo`, `cargo clippy -- -D warnings`.
