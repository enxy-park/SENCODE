# SunuIA 1.6

Assistant IA web indépendant, interface française et serveur Node.js.

## Déploiement Render
Le dépôt contient `render.yaml`. Connecter le dépôt GitHub à Render via Blueprint, puis configurer les clés dans les variables d'environnement du service.

Variables :
- `GEMINI_API_KEY` (recommandé)
- `GEMINI_MODEL` (défaut : `gemini-3.5-flash-lite`)
- `GROQ_API_KEY` (secours facultatif)
- `OPENROUTER_API_KEY` (secours facultatif)

Les clés ne doivent jamais être ajoutées au dépôt.

## Lancer localement
Node.js 18 ou supérieur :
```bash
npm start
```
Puis ouvrir http://localhost:3000.

## Fonctionnalités 1.6
- Interface responsive avec accueil, historique, bibliothèque, projets, paramètres et espace HTML/CSS/JS avec aperçu sandbox.
- Conversations locales au navigateur.
- Sélection automatique, Gemini, Groq ou OpenRouter.
- Flux de réponse, dictée vocale navigateur, pièces jointes texte et images pour Gemini.
- Vérification serveur sur `/api/health`.

## Limites connues
- Pas encore de comptes utilisateurs ni de synchronisation cloud.
- Historique et projets stockés localement sur l'appareil.
- La bibliothèque et la galerie sont des bases d'interface locales, pas un stockage cloud permanent.
- La dictée dépend du navigateur.
- L'exécution du code est isolée dans un iframe sandbox, mais ne doit pas être utilisée pour des données sensibles.
- La limitation de requêtes est en mémoire et basique ; ajouter une protection persistante et un contrôle de coûts avant une ouverture à grande échelle.
