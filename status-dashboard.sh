#!/bin/bash

clear
echo "╔════════════════════════════════════════════════════════════════╗"
echo "║          🚀 OBSERVABLE SHOP - CONTAINER STATUS 🚀              ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

echo "📦 RUNNING CONTAINERS:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

cd ~/observable-shop

# Check each container
services=(
  "observable-shop-db:PostgreSQL Database:5433"
  "observable-rabbitmq:RabbitMQ:5672"
  "observable-order-service:Order Service:3002"
  "observable-payment-service:Payment Service:3003"
  "observable-prometheus:Prometheus Metrics:9090"
  "observable-grafana:Grafana Dashboards:3000"
  "observable-kibana:Kibana Logs:5601"
  "observable-elasticsearch:Elasticsearch:9200"
  "observable-jaeger:Jaeger Tracing:16686"
  "observable-pgadmin:pgAdmin UI:5050"
  "observable-node-exporter:Node Exporter:9100"
  "observable-cadvisor:cAdvisor:8081"
)

count=0
for service in "${services[@]}"; do
  IFS=':' read -r container name port <<< "$service"
  status=$(docker ps --filter "name=$container" --format "{{.State}}")
  
  if [ "$status" = "running" ]; then
    echo "✅ $name (Port $port)"
    ((count++))
  else
    echo "❌ $name (Port $port)"
  fi
done

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Total Running: $count/${#services[@]} containers"
echo ""

echo "🌐 ACCESS THESE URLS:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  API Docs:        http://localhost:3001/api-docs"
echo "  RabbitMQ:        http://localhost:15672"
echo "  Prometheus:      http://localhost:9090"
echo "  Grafana:         http://localhost:3000 (admin/admin)"
echo "  Kibana:          http://localhost:5601"
echo "  Jaeger:          http://localhost:16686"
echo "  pgAdmin:         http://localhost:5050 (admin@observableshop.com/admin)"
echo ""

echo "📊 RESOURCE USAGE:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}" | grep observable-

echo ""
echo "✨ Ready to use!"
