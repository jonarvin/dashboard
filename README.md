# Dashboard

En personlig dashboard med uppgifter och påminnelser, vanor (både sådant du vill göra och sådant du vill avstå från) och träning från openGym och Google Health.

Allt ligger i en SQLite-fil på din egen maskin. Inget konto och ingen analys. Utöver Google, din openGym-server och webbläsarens notistjänst kontaktar servern bara GitHub, för att slå upp namnen på övningar ur openGyms öppna katalog.

## Titta först

    npm install
    npm run demo

Öppna http://localhost:3000. Datan är påhittad och försvinner när du stänger.

## Kör på riktigt

På datorn, bara för dig (kräver Node 22.13 eller senare):

    npm start

Med Docker, för att nå den från telefonen:

    cp .env.example .env    # fyll i lösenord och adress
    docker compose up -d --build

Containern lyssnar på `127.0.0.1:3000`. Sätt något som ger https framför, till exempel Caddy, Tailscale Serve eller Cloudflare Tunnel, och skriv den adressen i `PUBLIC_URL`. Notiser i telefonen kräver https.

Servern måste vara igång för att påminnelser ska skickas.

## Anslut Google Health (Fitbit)

Fitbit Air synkar till Google Health, och dashboarden läser därifrån via Google Health API. Du behöver en egen, gratis OAuth-klient:

1. Skapa ett projekt på https://console.cloud.google.com och aktivera **Google Health API**.
2. Fyll i **Google Auth Platform**. Välj External som målgrupp.
3. Under **Data Access**, lägg till de tre läsrättigheterna `googlehealth.activity_and_fitness.readonly`, `googlehealth.sleep.readonly` och `googlehealth.health_metrics_and_measurements.readonly`.
4. Under **Audience**, lägg till ditt eget Google-konto som testanvändare.
5. Under **Clients**, skapa en klient av typen Web application. Redirect-URI:n står i dashboarden under Inställningar, Google Health.
6. Klistra in klient-id och hemlighet där och tryck Spara och anslut.

**Så länge appen står som Testing hos Google går inloggningen ut efter 7 dagar.** Under Audience kan du välja Publish app för att slippa det. Google kan då visa en varning om att appen inte är verifierad.

Första synken hämtar 90 dagar. Därefter läses de senaste 14 dagarna om varje halvtimme.

## Anslut openGym

**Med egen openGym-server** (version med API tokens): skapa en nyckel i openGym under Inställningar, Integrations, API tokens. Ge den *See* på Workouts och Body weight. Klistra in adress och nyckel i dashboarden. Nyckeln gäller högst ett år.

**Bara appen i telefonen:** den har inget API att läsa från. Exportera allt som JSON och importera filen under Inställningar, openGym. Om exporten blir en zip, packa upp den och välj JSON-filen i den.

Styrkepass som finns både i openGym och på klockan räknas en gång, och får klockans puls.

## Bra att veta

- Säkerhetskopiera genom att stoppa appen och kopiera `data/` (eller Docker-volymen `data`). Mappen innehåller hälsodata och nycklar, så dela den inte.
- 1RM är uppskattat med Epleys formel från set med högst 12 reps.
- iPhone: lägg till sidan på hemskärmen och slå på notiser därifrån.
- Tester: `npm test`.
