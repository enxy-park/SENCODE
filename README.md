# SENCODE

Assistant IA en français avec interface web et réponses en langage naturel.

## Déploiement sur Render
1. Dans Render, crée un **Blueprint** depuis ce dépôt GitHub.
2. Render détectera automatiquement `render.yaml`.
3. Ajoute tes clés API dans les variables d'environnement du service.
4. Lance le déploiement et attends le statut Live.

Variables : `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`. Les clés doivent rester dans Render, jamais dans GitHub.

## Développement local
Node.js 18 ou plus récent, puis `npm start`. Ouvre http://localhost:3000.

## Limites à connaître
Cette version ne possède pas encore de comptes utilisateurs ni de quotas individuels. Les conversations sont conservées dans le navigateur. Une limite temporaire par adresse IP est incluse, mais elle ne remplace pas une protection anti-abus de production. Configure des plafonds de dépenses chez tes fournisseurs IA avant d'ouvrir le site au public.