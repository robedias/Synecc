-- SyNECC 012: B-tree indexes for exact lookups used by the address inventory (M05.3).
-- GiST suits containment (<<, >>=) but equality lookups per address were slow; longest-prefix match now probes
-- (customer, network) with B-tree for each possible prefix length.
CREATE INDEX IF NOT EXISTS dns_record_customer_ip_idx ON synecc.dns_record (customer_id, ip) WHERE ip IS NOT NULL;
CREATE INDEX IF NOT EXISTS ipam_subnet_customer_network_idx ON synecc.ipam_subnet (customer_id, network);
CREATE INDEX IF NOT EXISTS device_customer_mgmt_idx ON synecc.device (customer_id, mgmt_ip) WHERE mgmt_ip IS NOT NULL;
