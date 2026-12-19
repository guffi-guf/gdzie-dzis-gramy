# Gdzie dziś gramy? · Jastrzębie-Zdrój

Aplikacja dla mieszkańców: ogłaszasz, gdzie i kiedy grasz (plac zabaw, piłka, siatkówka, kosz, tenis, bieganie, rower, spacer), a inni dołączają jednym kliknięciem i piszą do grupy.

## Co jest w środku

- `server.js`: Node.js + Express, baza SQLite (wbudowany `node:sqlite`), logowanie przez Google.
- `public/`: strona na telefon (można ją dodać do ekranu głównego), `zasady.html` z zasadami i prywatnością.
- Bezpieczeństwo:
  - wpisy z placów zabaw widzą tylko zalogowani;
  - formularz nie pyta o dane dzieci;
  - spotkania znikają po zakończeniu, a po 7 dniach są usuwane z bazy;
  - przycisk „Zgłoś nadużycie”: wpis z 3 zgłoszeniami ukrywa się sam;
  - limity: 8 nowych spotkań na dobę i 30 wiadomości na godzinę na osobę;
  - innym pokazujemy tylko imię z inicjałem nazwiska;
  - każdy może usunąć swoje konto.
- Moderator (e-maile z `ADMIN_EMAILS`) może usuwać dowolne wpisy i wiadomości. Do tego API: `GET /api/admin/reports`, `POST /api/admin/events/:id/restore`, `POST /api/admin/users/:id/ban`.

## Identyfikator logowania Google (robisz raz, ok. 5 minut)

1. Wejdź na https://console.cloud.google.com/ i utwórz projekt „Gdzie dziś gramy”.
2. **APIs & Services → OAuth consent screen**: wybierz typ *External*, wpisz nazwę aplikacji i swój e-mail, a w *Authorized domains* podaj swoją domenę (np. `practice-guffi.tech`). Na koniec opublikuj aplikację (*Publish app*).
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**: typ *Web application*. W *Authorized JavaScript origins* wpisz `https://ADRES-TWOJEJ-STRONY`.
4. Skopiuj **Client ID** (kończy się na `.apps.googleusercontent.com`). To nie jest tajne hasło, ale musi trafić do `.env` jako `GOOGLE_CLIENT_ID`.

## Uruchomienie lokalne (test)

```bash
npm install
DEV_LOGIN=1 SECURE_COOKIE=0 node server.js   # http://localhost:3000, logowanie testowe bez Google
```

## Na serwer (Docker)

```bash
cp .env.example .env   # uzupełnij DOMAIN, GOOGLE_CLIENT_ID, ADMIN_EMAILS
docker compose up -d --build
```

Caddy sam pobiera certyfikat HTTPS, gdy domena wskazuje na serwer. Baza leży w wolumenie `gramy-data`.

## Przed startem

- W `public/zasady.html` uzupełnij administratora danych i adres kontaktowy (miejsca oznaczone „UZUPEŁNIJ”).
- Nigdy nie ustawiaj `DEV_LOGIN=1` na serwerze.
