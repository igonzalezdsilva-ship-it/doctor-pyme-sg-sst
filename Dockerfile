FROM ruby:3.2-slim

WORKDIR /app

RUN gem install webrick --no-document

COPY . .

# Resguardar copia semilla fuera del punto de montaje (/app/data) para inicializar
# automáticamente el Disco Persistente de Render únicamente en el primer arranque.
RUN mkdir -p /app/data/uploads /app/data/backups /app/backups /app/seed_data \
  && cp -R /app/data/. /app/seed_data/

ENV PORT=3000
ENV DATA_DIR=/app/data
ENV BACKUPS_DIR=/app/data/backups
EXPOSE 3000

CMD ["ruby", "server.rb"]
