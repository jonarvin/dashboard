# Dashboard

En personlig dashboard med uppgifter, vanor (göra, avstå, träna, sova) och hälsa. Det är en statisk sida utan server: allt i `docs/` publiceras som det är med GitHub Pages.

## Publicera

Settings, Pages, **Deploy from a branch**, välj gren och mappen `/docs`. Sidan hamnar på `https://<användare>.github.io/dashboard/`.

Pages från ett privat repo kräver GitHub Pro. Annars behöver repot vara publikt. Koden innehåller inga personliga uppgifter, och det du skriver in hamnar aldrig i repot.

## Bra att veta

- **Data sparas i webbläsaren** på den enhet du använder. Mobil och dator synkas inte. Flytta data med Inställningar, Säkerhetskopia.
- **iPhone:** lägg till sidan på hemskärmen först och använd den därifrån. Safari kan annars rensa data efter en vecka utan besök, och hemskärmsappen har en egen lagring.
- **Inga notiser.** En uppgift vars klockslag passerat visas som försenad när du öppnar sidan.
- **Offline:** efter första besöket öppnas sidan även utan täckning. Finns en ny version visas en knapp för att ladda om.
- **Säkerhetskopia:** sidan säger till på I dag när det gått 14 dagar sedan den senaste.
- **Träning** bockas av för hand, eller av sig själv de dagar klockan har ett pass. Promenader räknas inte. Tryck på en dag för att ändra.
- **Citat** visar ett stycke om dagen av främst stoikerna. Styckena ligger i `docs/citat.js`, översatta från fria engelska utgåvor.
- **Blocket** sparar medan du skriver och ritar. I ritläget ritar ett finger och två rullar sidan. En avriven sida går att ångra så länge meddelandet syns.
- **Sömn** fylls i med timmar och minuter, eller hämtas från Fitbit. Natten hör till dagen du vaknar. Egen tid vinner över klockans.

## Google Health (Fitbit)

1. Skapa ett projekt på https://console.cloud.google.com och aktivera **Google Health API**.
2. Fyll i **Google Auth Platform**, External som målgrupp, och lägg till dig själv som testanvändare under Audience.
3. Under Data Access, lägg till läsrättigheterna `googlehealth.activity_and_fitness.readonly`, `googlehealth.sleep.readonly` och `googlehealth.health_metrics_and_measurements.readonly`.
4. Under Clients, skapa en klient av typen Web application. Adresserna att fylla i står i dashboarden under Inställningar, Google Health.
5. Klistra in klient-id:t där. Någon hemlighet behövs inte.

Utan server gäller inloggningen ungefär en timme, så tryck på Synka Fitbit när du vill ha ny data.

## Utveckling

    npm start    # http://localhost:3000
    npm test
    npm run version    # kör efter ändringar i docs/, annars når de inte fram till den som redan har sidan

En tidigare version med server, push-notiser och automatisk synk finns i git-historiken (commit `57b6f94`).
