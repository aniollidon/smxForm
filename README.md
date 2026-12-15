# palamForm

Plataforma d'entregues (quizzes) autocorregibles amb integració amb Google Classroom.

## Requisits
Node 18+, un projecte a Google Cloud amb OAuth 2.0 (tipus Web) i l'API de Classroom activada.
URI de redirecció autoritzades:
- Desenvolupament: `http://localhost:5173/auth/google/callback` i `http://localhost:5173/auth/classroom/callback`.
- Producció (un sol port): `https://el-teu-domini/auth/google/callback` i `https://el-teu-domini/auth/classroom/callback`.
- Per activar l'entrega d'alumnes a Classroom, afegeix també `http://localhost:5173/auth/student-classroom/callback` o `https://el-teu-domini/auth/student-classroom/callback`, segons l'entorn.

## Posada en marxa (desenvolupament)
```
cd server && cp .env.example .env   # omple GOOGLE_CLIENT_ID/SECRET, SESSION_SECRET, SEED_TEACHERS
npm install && npx prisma db push
npm run dev                          # API a :3001
cd ../client && npm install && npm run dev   # web a :5173
```

### Provar rols virtuals en local
Per provar l’alumne, el professor i l’administrador sense Google, prepara una base de dades temporal i activa l’inici de sessió de desenvolupament en una terminal:
```
cd server
DATABASE_URL="file:/tmp/palamform-virtuals.db" npx prisma db push
DATABASE_URL="file:/tmp/palamform-virtuals.db" DEV_LOGIN=1 NODE_ENV=development BASE_URL=http://localhost:5173 ALLOWED_DOMAIN=local.test SEED_TEACHERS= SEED_TEACHER_ADMINS= CLASSROOM_STUDENT_TURN_IN=0 GOOGLE_CLIENT_ID= GOOGLE_CLIENT_SECRET= npm run dev
```
En una segona terminal, executa `cd client && npm run dev`. A la pàgina d’inici de sessió hi ha accessos per a cada rol virtual. Aquestes rutes només s’activen amb `DEV_LOGIN=1` fora de producció; no ho activis en un entorn públic.

Producció: `cd client && npm run build` i `NODE_ENV=production npm start` a `server` (serveix `client/dist`).

## Producció amb PM2
El backend serveix el frontend compilat i l'API des del mateix port (`3001`). PM2 executa un únic procés Node.

1. Copia `.env.production.example` a `server/.env` i configura `BASE_URL`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID` i `GOOGLE_CLIENT_SECRET`.
2. Instal·la les dependències, genera la base de dades i compila el frontend:
```
npm install --global pm2
cd server && npm ci && npx prisma db push
cd ../client && npm ci && npm run build
cd ..
```
3. Inicia i desa el procés de PM2:
```
pm2 start ecosystem.config.cjs --env production
pm2 startup
pm2 save
```
Executa també la comanda `sudo` que imprimeix `pm2 startup` per habilitar l'inici automàtic després d'un reinici. L'app queda disponible a `http://localhost:3001` (o al domini que apunta al servei). Per desplegar una nova versió, torna a compilar el frontend i executa `pm2 restart smxform --update-env`.

## Professors
Són usuaris a la BD amb `role=TEACHER`: `SEED_TEACHERS` (al `.env`) o `npm run add-teacher -- correu@inspalamos.cat`. Els administradors tenen `role=TEACHER_ADMIN`; es poden configurar amb `SEED_TEACHER_ADMINS` o crear amb `npm run add-teacher -- correu@inspalamos.cat --admin`.
Qui entra amb @inspalamos.cat i no és professor és alumne.

### Compartir pràctiques
Les pràctiques són privades per defecte. El propietari pot compartir-ne l'accés amb un professor existent des de la biblioteca; els col·laboradors poden editar-les i revisar intents i notes. La biblioteca separa les pràctiques pròpies de les compartides. Un administrador pot consultar totes les pràctiques i filtrar-les per propietari.

Les accions de Google Classroom són independents de l'accés a la pràctica: cada vinculació queda associada al professor que l'ha creada, i només aquest compte pot exportar-hi notes o retornar tasques. Altres professors amb accés poden col·laborar en la correcció, però no enviar canvis a Classroom.

En actualitzar una instal·lació existent, fes una còpia de seguretat i executa `cd server && npx prisma db push` abans de reiniciar el servidor. Les vinculacions de Classroom ja existents continuen associades al propietari original de la pràctica.

### Classes de la biblioteca
Cada entrega té una classe (assignatura) per organitzar la biblioteca del professor. A «Configuració» es pot seleccionar una classe existent o escriure'n una de nova; si es deixa en blanc, s'assigna «General». Les entregues existents i les importades també comencen a «General», i les còpies conserven la classe original. La biblioteca mostra les entregues agrupades en seccions per classe i només mostra les classes amb entregues. Aquesta etiqueta és privada de la biblioteca i no modifica els cursos de Google Classroom ni el fitxer JSON exportat.

En actualitzar una instal·lació existent, executa `cd server && npx prisma db push` abans de reiniciar el servidor per afegir el camp amb el valor predeterminat «General».

### Correcció amb LLM
Els criteris de correcció i l'opció de permetre la cerca web es desen per pregunta, amb el botó de desar o en iniciar una avaluació. La cerca web està desactivada per defecte.

Des de l'editor de l'entrega es poden avaluar totes les respostes pendents compatibles amb LLM amb el model predeterminat i els criteris i l'opció de cerca desats de cada pregunta. El progrés mostra el resultat i els errors per pregunta; les respostes buides, invàlides o de tipus no compatible queden pendents de revisió manual. El procés continua en segon pla si es tanca la pantalla, però s'interromp en reiniciar el servidor i es pot tornar a iniciar per a les respostes encara pendents. El progrés es desa en memòria i requereix una sola instància del servidor.

En actualitzar una instal·lació existent, executa `cd server && npx prisma db push` abans de reiniciar el servidor per afegir l'opció de cerca web a la base de dades.

## Classroom
El professor connecta Classroom des de l'editor de l'entrega, tria el curs i es crea una tasca (esborrany) amb el mateix nom i l'enllaç al quiz. Cal publicar-la al Classroom: l'accés a l'enllaç només es permet als alumnes amb la tasca assignada i mentre sigui publicada i dins del termini. «Exporta notes» envia la nota (millor o última) a cada alumne.

### Entrega a Classroom (activació opcional)
Per defecte està desactivada i no canvia el login ni les connexions existents. **Abans de desplegar aquesta versió**, fes una còpia de seguretat de la base de dades i executa `cd server && npx prisma db push` per afegir un camp opcional als intents; prova la migració primer en una còpia. Per activar la funcionalitat, configura la URI de redirecció indicada més amunt i el permís `https://www.googleapis.com/auth/classroom.coursework.me` a Google Cloud; comprova també les polítiques del centre i, si escau, la verificació OAuth. Prova-ho primer amb comptes i tasques de prova, i després defineix `CLASSROOM_STUDENT_TURN_IN=1` i reinicia el servidor.

L'alumne entrega primer a palamForm: les respostes queden desades encara que Classroom falli o es denegui el permís. A la pantalla de resultat pot autoritzar el seu mateix compte de Google i reintentar la sincronització. El permís permet gestionar les seves tasques de Classroom; Google indica que entregar pot transferir al professor la propietat dels fitxers adjunts de Drive. Es processen les tasques assignades i disponibles als cursos vinculats; una tasca ja entregada no es torna a enviar i una tasca retornada pel professor es deixa intacta. Es mostren errors per curs. Google només permet aquesta operació si la tasca o un complement associat pertany al mateix projecte de Google Cloud; les tasques vinculades manualment poden fallar.

Només són sincronitzables els intents enviats amb la funcionalitat activada i els vincles existents en aquell moment; els intents antics i els cursos vinculats després no es modifiquen. Els vincles desvinculats posteriorment no se sincronitzen. La disponibilitat i les pròrrogues es comproven segons la configuració actual, comparant el termini amb la data d'entrega; si el professor les canvia abans d'un reintent, el resultat pot variar.

L'estat de Classroom es consulta abans d'entregar, però la consulta i l'entrega no són una operació atòmica: un retorn simultani del professor podria produir una discrepància. L'alumne ha de revisar els errors i, si cal, l'estat a Classroom.

L'autorització d'alumne utilitza només un token d'accés temporal en memòria, sense refresh token ni tokens d'alumne a la base de dades. Cal tornar a autoritzar quan caduqui, es tanqui la sessió o es reiniciï el servidor. No hi ha reintents automàtics en segon pla; l'alumne els pot iniciar des del resultat. Amb diverses instàncies cal una gestió compartida dels tokens o bé mantenir la sessió a la mateixa instància.

L'exportació es fa en un procés en segon pla que el navegador consulta cada 500 ms: es veu l'alumne actual, la barra de progrés, el temps i l'estimació restant, els comptadors d'actualitzats/errors i el detall de cada alumne, i es pot cancel·lar. En tornar-ho a provar se salten els alumnes que ja tenen la nota exportada igual (llevat que s'enviïn les tasques als alumnes). Els processos viuen en memòria: amb diverses instàncies de PM2 caldria un emmagatzematge compartit.


## Tests
`cd server && npm test` (motor de correcció).
