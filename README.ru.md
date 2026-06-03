<div align="center">

<br/>

<img src="docs/BLACKHORN.svg" alt="BLACKHORN" width="460"/>

<br/>

### Оркестратор Безопасности

**Авторизованные наступательно-оборонительные оценки безопасности, полностью автоматизированные.**

<br/>

[![Версия](https://img.shields.io/badge/версия-0.1.0-0d0d0d?style=flat-square&labelColor=0d0d0d&color=00e5e5)](https://github.com/DonatoReis/blackhorn/releases)
[![Платформа](https://img.shields.io/badge/платформа-macOS%20%7C%20Linux-0d0d0d?style=flat-square&labelColor=0d0d0d&color=00e5e5)](#установка)
[![Лицензия](https://img.shields.io/badge/лицензия-проприетарная-0d0d0d?style=flat-square&labelColor=0d0d0d&color=444)](LICENSE)
[![Tauri](https://img.shields.io/badge/Tauri-v2-0d0d0d?style=flat-square&labelColor=0d0d0d&color=24c8db)](https://tauri.app)
[![Go](https://img.shields.io/badge/Go-1.26-0d0d0d?style=flat-square&labelColor=0d0d0d&color=00ADD8)](https://golang.org)
[![React](https://img.shields.io/badge/React-19-0d0d0d?style=flat-square&labelColor=0d0d0d&color=61dafb)](https://react.dev)

<br/>

[English](README.md) · [Português (BR)](README.pt-BR.md) · [Español](README.es.md) · **Русский** · [中文](README.zh.md)

</div>

---

## Обзор

BLACKHORN — это **настольный оркестратор безопасности**, который объединяет стандартные наступательные инструменты в единый согласованный конвейер — от пассивной разведки до глубокого сканирования уязвимостей — без какого-либо ручного связующего кода.

Вы выбираете цель, профиль сканирования, а BLACKHORN делает всё остальное: строит план выполнения, запускает каждый инструмент в правильном порядке, коррелирует находки, оценивает риск и генерирует профессиональный отчёт о пентесте. Всё локально, с полным контролем над ограничениями скорости и областью действия.

> **Только авторизованное использование.** BLACKHORN требует явного подтверждения авторизации перед выполнением любого активного сканирования. Наступательное сканирование целей, которыми вы не владеете или на которые у вас нет письменного разрешения, является незаконным в большинстве юрисдикций.

---

## Скриншоты

<div align="center">
<table>
<tr>
<td align="center"><b>Ввод Цели & Профили Сканирования</b></td>
<td align="center"><b>План Выполнения — DAG Модулей</b></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/home.png" width="420" alt="Target Input"/></td>
<td align="center"><img src="docs/screenshots/target.png" width="420" alt="Scan Plan"/></td>
</tr>
</table>
</div>

---

## Возможности

### Профили Сканирования

| Профиль | Интенсивность | Описание |
|---------|---------------|----------|
| `passive` | ◼ Пассивный | DNS, WHOIS, сертификаты, Wayback — без активных запросов |
| `stealth` | ◼ Пассивный | Аналогично пассивному, меньший след |
| `fast` | ◼◼ Безопасный Активный | Быстрое HTTP-зондирование + сканирование портов |
| `safe_active` | ◼◼ Безопасный Активный | Полная разведка без навязчивых зондов |
| `standard` | ◼◼◼ Стандартный | Полный конвейер: разведка → краулинг → сканирование уязвимостей |
| `deep` | ◼◼◼◼ Агрессивный | Все модули, максимальная глубина |
| `aggressive` | ◼◼◼◼ Агрессивный | Deep + без ограничений скорости — требует одобрения |

### Конвейер Модулей

BLACKHORN оркестрирует **29+ инструментов безопасности** в 5 этапах. Каждый модуль объявляет, что потребляет и производит; планировщик автоматически строит граф зависимостей DAG.

```
Этап 0 — Пассивная Разведка
  subfinder · simplerecon · whois · dig · openssl · trufflehog · gitleaks

Этап 1 — Активное Зондирование
  dnsx · naabu · httpx · waybackurls · paramspider · takeover

Этап 2 — Fingerprinting и Обогащение
  whatweb · uro · unfurl · testssl · corsy · arjun · sensitive · graphql

Этап 3 — Краулинг + Валидация URL
  katana → httpx-validate (фильтр anti-soft-404)

Этап 4 — Сканирование Уязвимостей
  nuclei · kxss · dalfox · wpscan · ssti · openredirect · verbtamper · jwtaudit
```

### Движок Anti-Soft-404

BLACKHORN включает трёхуровневую систему снижения ложных срабатываний для исторических URL:

1. **Фильтр Этапа 1** — `httpx` отбрасывает эндпоинты с заголовками soft-404 или почти пустыми телами до их попадания в контекст
2. **Фильтр Этапа 3** — `katana` отбрасывает ответы не-200 и тела soft-404 из результатов инлайн-краулинга
3. **Модуль `httpx-validate`** — выделенный второй проход httpx, валидирующий все исторические/обходные URL перед запуском атакующих модулей

### Отчёты

Экспорт в 7 форматах прямо из интерфейса:

| Формат | Применение |
|--------|-----------|
| **HTML** | Полный интерактивный отчёт со встроенными стилями |
| **PDF** | Печатная версия для руководства |
| **JSON** | Машиночитаемые находки для интеграций |
| **CSV** | Импорт в таблицы для отслеживания |
| **Markdown** | Отчёты, совместимые с Git |
| **SARIF** | GitHub Code Scanning / интеграция с IDE |
| **ZIP-архив доказательств** | Сырой пакет доказательств запросов/ответов |

Поддерживаются типы отчётов **Технический** и **Исполнительный**.

### Другие Возможности

- **Автообновление** — подписанные манифесты обновлений (ed25519), загрузка и установка в приложении
- **Оценка уверенности** — каждая находка получает машинную оценку уверенности перед отображением
- **Журнал решений** — каждое решение о пропуске/отбрасывании, принятое конвейером, записывается и доступно для просмотра в реальном времени
- **Уровень наблюдаемости** — метрики по модулям, подсчёт активов, частоты находок
- **Оценка рисков** — агрегированная оценка риска в стиле CVSS (0–10) по сканированию
- **Политика области действия** — определите разрешённые домены и заблокированные CIDR; все модули соблюдают это
- **Ограничение скорости** — глобальные и профильные ограничения предотвращают случайный DoS
- **Обнаружение DNS с подстановочными знаками** — модули перестановок становятся консервативными, когда `*.domain` разрешается во что-либо
- **Палитра команд** — навигация с фокусом на клавиатуре (`⌘K` по умолчанию)
- **Режим фокусировки** — полноэкранный вид сканирования с минимальным интерфейсом
- **Пользовательские сочетания клавиш** — полностью перенастраиваемые через настройки

---

## Архитектура

### Технологический Стек

| Уровень | Технология |
|---------|-----------|
| Оболочка рабочего стола | Tauri v2 (Rust) |
| Фронтенд | React 19, TypeScript, Vite 8, Zustand |
| Основной бэкенд | Go 1.26 |
| HTTP-маршрутизатор | chi v5 |
| База данных | SQLite (via `mattn/go-sqlite3`) |
| IPC | Команды Tauri + Server-Sent Events |
| Обновления | Tauri Updater v2 + подписи ed25519 |
| Сборка | Cargo + инструментарий Go + Vite |

---

## Требования

### Инструменты Выполнения

| Инструмент | Используется для |
|------------|-----------------|
| [subfinder](https://github.com/projectdiscovery/subfinder) | Обнаружение поддоменов |
| [dnsx](https://github.com/projectdiscovery/dnsx) | DNS-разрешение и зондирование |
| [httpx](https://github.com/projectdiscovery/httpx) | Веб-зондирование и валидация |
| [naabu](https://github.com/projectdiscovery/naabu) | Сканирование портов |
| [nuclei](https://github.com/projectdiscovery/nuclei) | Обнаружение уязвимостей |
| [katana](https://github.com/projectdiscovery/katana) | Веб-краулинг |
| [waybackurls](https://github.com/tomnomnom/waybackurls) | Обнаружение исторических URL |
| [dalfox](https://github.com/hahwul/dalfox) | XSS-сканирование |
| [kxss](https://github.com/tomnomnom/hacks/tree/master/kxss) | Обнаружение отражённого XSS |
| [wpscan](https://github.com/wpscanteam/wpscan) | Аудит WordPress |
| [testssl.sh](https://github.com/drwetter/testssl.sh) | TLS-аудит |
| [whatweb](https://github.com/urbanadventurer/WhatWeb) | Веб-fingerprinting |
| [trufflehog](https://github.com/trufflesecurity/trufflehog) | Обнаружение секретов |
| [gitleaks](https://github.com/gitleaks/gitleaks) | Сканирование секретов Git |
| [corsy](https://github.com/s0md3v/Corsy) | Неправильные настройки CORS |
| [arjun](https://github.com/s0md3v/Arjun) | Обнаружение HTTP-параметров |
| [uro](https://github.com/s0md3v/uro) | Дедупликация URL |
| [unfurl](https://github.com/tomnomnom/unfurl) | Разбор URL |
| [simplerecon](https://github.com/storenth/simplerecon) | Фреймворк разведки |
| [paramspider](https://github.com/devanshbatham/ParamSpider) | Обнаружение параметров |

Экран **Инструменты** BLACKHORN показывает, какие инструменты установлены, и позволяет установить недостающие одним кликом.

### Зависимости Сборки

- [Go 1.22+](https://golang.org/dl/)
- [Node.js 20+](https://nodejs.org)
- [Rust + Cargo](https://rustup.rs/) (stable)
- [Tauri CLI v2](https://tauri.app/start/prerequisites/) (`npm install -g @tauri-apps/cli`)

---

## Установка

### Загрузка (Рекомендуется)

Предварительно собранные установщики доступны на странице [Releases](https://github.com/DonatoReis/blackhorn/releases).

| Платформа | Файл |
|-----------|------|
| macOS (Apple Silicon) | `BLACKHORN_0.x.x_aarch64.dmg` |
| macOS (Intel) | `BLACKHORN_0.x.x_x64.dmg` |
| Linux (x86_64) | `blackhorn_0.x.x_amd64.AppImage` |

### Сборка из Исходного Кода

```bash
# 1. Клонируйте репозиторий
git clone https://github.com/DonatoReis/blackhorn.git
cd blackhorn

# 2. Установите зависимости Node.js
npm install

# 3. Соберите бинарный файл Go core
npm run core:build          # macOS Apple Silicon
npm run core:build:linux    # Linux x86_64

# 4. Соберите и упакуйте настольное приложение локально
npm run app:build

# Установщик будет в: src-tauri/target/release/bundle/
```

### Режим Разработки

```bash
# Соберите core + запустите Tauri dev с hot-reload
npm run dev:full

# Или по отдельности:
npm run core:build    # собрать бинарный файл Go один раз
npm run tauri dev     # запустить сервер разработки Tauri
```

---

## Безопасность

BLACKHORN — инструмент безопасности, и его собственная безопасность важна.

- **Применение области действия**: все модули проверяют `ScopePolicy` перед отправкой запросов; цели вне области действия блокируются на уровне исполнителя
- **Подпись обновлений**: каждый артефакт обновления проверяется по встроенному публичному ключу ed25519; изменённые или неподписанные обновления отклоняются
- **Без телеметрии**: BLACKHORN не отправляет данные сканирования, находки или метрики использования на внешние серверы
- **Локальный приоритет**: все данные хранятся в локальной базе SQLite; ничто не покидает ваш компьютер, если вы явно не экспортируете

Для сообщения об уязвимости откройте [GitHub Security Advisory](https://github.com/DonatoReis/blackhorn/security/advisories/new) — не открывайте публичный issue.

---

## Участие в Разработке

Pull request'ы приветствуются. Для значительных изменений сначала откройте issue для обсуждения подхода.

### Руководящие Принципы

- Сохраняйте модули самодостаточными: один файл Go на обёртку инструмента
- Каждый новый модуль должен иметь хотя бы один тест в `_test.go`
- Запустите `npm run typecheck` и `npm run core:test` перед отправкой
- Следуйте существующему стилю кода
- Сообщения коммитов: повелительное наклонение, настоящее время (`Add katana timeout option`)

---

## Лицензия

BLACKHORN является проприетарным программным обеспечением. См. [LICENSE](LICENSE) для получения условий.

Встроенные инструменты безопасности (subfinder, nuclei, katana и т. д.) подпадают под действие своих собственных лицензий.

---

<div align="center">

Создан для авторизованных специалистов по безопасности.

**[Releases](https://github.com/DonatoReis/blackhorn/releases) · [Issues](https://github.com/DonatoReis/blackhorn/issues) · [Безопасность](https://github.com/DonatoReis/blackhorn/security)**

</div>
