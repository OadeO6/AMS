#!/bin/bash
set -e

host="${DB_HOST:-postgres}"
port="${DB_PORT:-5432}"
user="${DB_USER:-ams_user}"
db="${DB_NAME:-ams_db}"
password="${DB_PASSWORD:-ams_pass}"

echo "Waiting for PostgreSQL at $host:$port..."
until PGPASSWORD="$password" psql -h "$host" -p "$port" -U "$user" -d "$db" -c '\q' 2>/dev/null; do
  echo "PostgreSQL is unavailable — sleeping"
  sleep 1
done
echo "PostgreSQL is available"
