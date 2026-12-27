-- Run against payment_db
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY,
  order_id VARCHAR(64) NOT NULL UNIQUE,
  amount DECIMAL(10,2) NOT NULL CHECK (amount > 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('SUCCESS', 'FAILED')),
  created_at TIMESTAMP DEFAULT NOW()
);
