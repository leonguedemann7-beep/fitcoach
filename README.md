# FitCoach

Persönlicher Fitness-Coach als Web-App fürs iPhone (zum Home-Bildschirm hinzufügen). Alle Daten bleiben lokal auf dem Gerät (IndexedDB), kein Server, keine Accounts.

- **Essen:** Kalorienzähler mit Open-Food-Facts-Suche, Barcode-Scanner, Foto-Erkennung (Gemini), eigene Lebensmittel, „Wie gestern“
- **Training:** Plan vom Coach oder aus Vorlagen, Sätze/Gewichte protokollieren, Steigerungsvorschläge, Pausentimer, Rekorde
- **Coach:** Chat (Google Gemini, Gratis-Stufe, eigener Schlüssel pro Person), trägt Essen und Sport aus Text ein, wöchentliche kcal-Anpassung über den Gewichtstrend
- **Fortschritt:** Gewicht mit 7-Tage-Schnitt, wöchentliche Körperfotos (bleiben lokal), Statistik
- **Backup:** Export/Import als JSON (ohne KI-Schlüssel)

Barcode-Scanner: [ZXing](https://github.com/zxing-js/browser) (Apache-2.0), mitgeliefert in `vendor/`.
