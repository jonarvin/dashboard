# Dashboard

En personlig dashboard med uppgifter, vanor (göra, avstå, träna), sömn, lugnande övningar, citat och anteckningar. Det är en statisk sida utan server: allt i `docs/` publiceras som det är med GitHub Pages.

## Publicera

Settings, Pages, **Deploy from a branch**, välj gren och mappen `/docs`. Sidan hamnar på `https://<användare>.github.io/dashboard/`.

Pages från ett privat repo kräver GitHub Pro. Annars behöver repot vara publikt. Koden innehåller inga personliga uppgifter, och det du skriver in hamnar aldrig i repot.

## Bra att veta

- **Data sparas i webbläsaren** på den enhet du använder. Mobil och dator synkas inte. Flytta data med Inställningar, Säkerhetskopia.
- **iPhone:** lägg till sidan på hemskärmen först och använd den därifrån. Safari kan annars rensa data efter en vecka utan besök, och hemskärmsappen har en egen lagring.
- **Inga notiser.** En uppgift vars klockslag passerat visas som försenad när du öppnar sidan.
- **Offline:** efter första besöket öppnas sidan även utan täckning. Finns en ny version visas en knapp för att ladda om.
- **Säkerhetskopia:** sidan säger till på I dag när det gått 14 dagar sedan den senaste.
- **Träning** bockas av för hand. Tryck på en dag för att ändra.
- **Citat** visar ett stycke om dagen av främst stoikerna. Styckena ligger i `docs/citat.js`, översatta från fria engelska utgåvor.
- **Lugn** har två andningsövningar och en övning för sinnena. Inget sparas. Öppna den direkt med `#lugn` sist i adressen.
- **Blocket** sparar medan du skriver och ritar. I ritläget ritar ett finger och två rullar sidan. En avriven sida går att ångra så länge meddelandet syns.
- **Sömn** är ingen vana, bara en tid per natt med en trend under. Natten hör till dagen du vaknar.

## Utveckling

    npm start    # http://localhost:3000
    npm test
    npm run version    # kör efter ändringar i docs/, annars når de inte fram till den som redan har sidan

En tidigare version med server, push-notiser och automatisk synk finns i git-historiken (commit `57b6f94`).
