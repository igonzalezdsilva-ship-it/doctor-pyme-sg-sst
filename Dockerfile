FROM ruby:3.2-slim

WORKDIR /app

# Utilidades livianas de compresión multimedia y documentos (compatibles con Render Starter 512 MB RAM):
#   - webp (cwebp) + libvips-tools (vipsthumbnail/vips): imágenes/logos/firmas WebP sin EXIF
#   - ghostscript (gs) + qpdf: compresión de PDFs escaneados 120-150 DPI + linearización
#   - ffmpeg: transcodificación segura H.264 720p +faststart (1 hilo, cola de 1 video a la vez)
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
     webp \
     libvips-tools \
     ghostscript \
     qpdf \
     ffmpeg \
     ca-certificates \
  && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

RUN gem install webrick --no-document

COPY . .

# Resguardar copia semilla fuera del punto de montaje (/app/data) para inicializar
# automáticamente el Disco Persistente de Render ÚNICAMENTE en el primer arranque vacío.
# Nunca se copia backups/ ni se sobrescriben datos existentes en tiempo de ejecución.
RUN mkdir -p /app/data/uploads /app/data/storage /app/data/backups /app/backups /app/seed_data \
  && cp -R /app/data/. /app/seed_data/ \
  && chmod -R u+rwX,g+rwX /app/data /app/seed_data

ENV PORT=3000
ENV DATA_DIR=/app/data
ENV STORAGE_DIR=/app/data/storage
ENV BACKUPS_DIR=/app/data/backups
ENV RUBYOPT="-W0"
EXPOSE 3000

CMD ["ruby", "server.rb"]
