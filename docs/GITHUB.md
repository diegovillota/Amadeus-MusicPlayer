# Publicar en GitHub

El repositorio local usa la rama `main`. No contiene la biblioteca del usuario, dependencias descargadas, pruebas manuales ni instaladores.

1. Crea un repositorio vacío en tu cuenta de GitHub, sin añadir otro README.
2. Añade su URL como remoto: `git remote add origin URL_DEL_REPOSITORIO`.
3. Revisa los archivos y crea un commit: `git add .` y `git commit -m "Preparar Amadeus para Windows"`.
4. Sube la rama: `git push -u origin main`.
5. En Actions, el flujo Windows ejecuta las pruebas y adjunta el instalador. También puede iniciarse manualmente.
6. Para una publicación, crea una Release y adjunta el instalador generado. No añadas el ejecutable a Git.

Antes de hacer público el código, el propietario debe elegir su licencia. Preparar el repositorio no lo publica ni concede permisos de redistribución. El flujo de CI necesita acceso de red para descargar dependencias y los componentes de empaquetado.
