# 🎙️ Enregistreur Salon

Application web pour téléphone (PWA) qui sert à visiter des stands de salon :

1. Saisir le nom du stand et choisir une catégorie (**Agentic AI**, **Robotique humanoïde**, **Autre innovation**).
2. Enregistrer la conversation, **même hors connexion**. À l'écran, toucher chaque question au moment où on la pose.
3. Plus tard, transcrire **sur le téléphone** avec Whisper : pas de clé API, pas de serveur, aucune donnée envoyée. Chaque réponse est rattachée à sa question grâce aux repères posés pendant l'enregistrement.
4. Exporter un compte rendu en Markdown ou un tableau CSV.

## Installation sur Android

1. Ouvrir `https://jocasstest.github.io/Enregistreur_Salon/` dans **Chrome**.
2. Menu ⋮ → **Ajouter à l'écran d'accueil** (ou **Installer l'application**).
3. Ouvrir l'app, aller dans **Réglages**, puis **Télécharger le modèle maintenant** (en Wi-Fi, environ 80 Mo).
4. Faire un essai de 30 secondes : enregistrer, toucher Q1, parler, terminer, puis transcrire.

## Bon à savoir

- Les enregistrements restent dans le stockage du navigateur sur le téléphone. Exportez-les (audio + compte rendu) après le salon.
- L'écran reste allumé automatiquement pendant l'enregistrement et la transcription.
- Un enregistrement interrompu (app fermée, batterie) est récupéré au redémarrage : l'audio est sauvegardé toutes les 2 secondes.
- La transcription prend environ 0,3 à 1 fois la durée de l'audio, selon le téléphone. Gardez l'app au premier plan.
- Pour modifier les questions : **Réglages → Questions par catégorie**.

## Technique

HTML/JS sans build. Transformers.js 3.8.1 et ONNX Runtime Web se trouvent dans `vendor/`. Les modèles `onnx-community/whisper-base` et `whisper-small` sont téléchargés depuis Hugging Face au premier usage puis gardés en cache.
