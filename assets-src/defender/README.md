# Defender 110: figures

The body is procedural (`src/vehicle/model/defender/`). The stock car is a built truck: 40x14.5 mud tyres, 11 cm of lift, roof rack with 118 kg, 4.27 axles, so the factory figures bound it and are not its target.

| | Real | Where from |
|---|---|---|
| Kerb weight | 2055–2230 kg by body; 2126 kg weighed | 110 technical data sheet; autozeitung.de test, 2.2 TD4 |
| 0–100 km/h, 2.2 TD4 (122 PS) | 15.6 s | autozeitung.de |
| 100–0 km/h | 47.2 m cold, 48.7 m warm | autozeitung.de |
| Turning circle, 110 | 13.41 m between kerbs | Td5 workshop manual |
| Steering | 3.375 turns, 19.3 to 14.3 : 1 | Td5 workshop manual |
| Track | 1.486 m (the game's body and wheels: 1.64 m) | technical data sheet |
| Side grip of a lifted 4x4 on off-road tyres, asphalt | 0.72 g (Jeep Wrangler 392) | edmunds.com test |

- `drive.loss` 0.10: with it the game's 2.4 TDCi, 4.6 V8 and 5.0 V8 Defenders accelerate close to the measured trucks.
- `build` bars, dampers and brakes: estimates for a truck this tall and heavy, set by lean, by stopping distance and by the load left on the lightest wheel over diagonal 35 cm blocks.
- 40" tyres touch the body at about 25° of lock, so the turning circle is 15 m.
