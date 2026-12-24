# Kestrel KG-Series Edge Gateway Datasheet

Document KG-DS-07, revision 7, effective 3 March 2025. Applies to the KG-200 and KG-400 running firmware 5.2 or later. Values are for a 25 °C ambient temperature unless a section says otherwise.

## 1. Product Overview

The KG-Series connects industrial sensors to Kestrel Cloud. The KG-200 is a compact DIN-rail unit for single machines. The KG-400 is a rack-mountable unit for production lines and adds a second Ethernet port, a cellular modem slot and a hardware security module.

Both models run the same firmware image. Features that need missing hardware, such as cellular failover on a KG-200, stay visible in the local console but are greyed out.

## 2. Hardware Specifications

| Specification | KG-200 | KG-400 |
|---|---|---|
| Processor | Dual-core 1.2 GHz | Quad-core 1.8 GHz |
| Memory | 1 GB | 4 GB |
| Local storage | 16 GB eMMC | 128 GB SSD |
| Ethernet ports | 1 × 1 GbE | 2 × 1 GbE |
| Maximum paired sensors | 64 | 512 |
| Typical power draw | 6 W | 18 W |
| Peak power draw | 11 W | 34 W |
| Ingress rating | IP40 | IP30 |
| Weight | 310 g | 1.9 kg |

Both models accept a 12–48 V DC supply. The KG-400 also accepts an optional second supply for redundancy. If the primary supply drops below 10.5 V, it switches to the second supply within 20 ms.

### 2.1 Environmental Limits

The KG-200 operates from -20 °C to 60 °C. The KG-400 operates from 0 °C to 50 °C because its SSD is not rated for freezing temperatures. Above 45 °C the KG-400 throttles its processor to 1.2 GHz, which halves the maximum ingest rate described in section 3.

Relative humidity must stay between 5% and 90%, non-condensing. Neither model is certified for use in explosive atmospheres.

## 3. Telemetry and Buffering

The KG-200 sustains an ingest rate of 2,000 messages per second. The KG-400 sustains 25,000 messages per second. Messages above the sustained rate are queued in memory for up to 30 seconds and then dropped, oldest first.

When the uplink to Kestrel Cloud is lost, telemetry is written to local storage. At the sustained rate and the default 200-byte message size, a KG-200 can buffer for 7 hours and a KG-400 for 5 hours. Buffered data is replayed in order once the uplink returns, at no more than 40% of the uplink bandwidth so that live data is not delayed.

Buffered data is encrypted with AES-256-GCM. On the KG-400 the key is held in the hardware security module. On the KG-200 the key is held in a protected flash partition.

## 4. Connectivity

Sensors connect over Modbus TCP, OPC UA or MQTT 5. The uplink uses MQTT over TLS 1.3 on TCP port 8883. TLS 1.2 is accepted only when the "legacy uplink" option is on, and that option is removed in firmware 6.0.

Cellular failover is available on the KG-400 with the CM-4 modem module. The gateway switches to cellular after the Ethernet uplink has been down for 15 seconds, and switches back after the Ethernet uplink has been stable for 120 seconds.

## 5. Firmware Updates

Firmware is signed with Ed25519 and is rejected if the signature does not verify. Each gateway has two firmware slots. An update is written to the inactive slot, and the gateway rolls back automatically if it cannot reach Kestrel Cloud within 10 minutes of restarting.

Security fixes are provided for 5 years after a model's last date of sale. Feature updates are provided for 3 years after the last date of sale.

## 6. Warranty

Hardware is covered for 36 months from the delivery date. Registering the device within 60 days of delivery extends the cover to 60 months. The warranty does not cover damage from supply voltages above 48 V, liquid ingress, or opening the enclosure.

Replacement units ship within 2 business days after a return request is approved. Customers on the Enterprise plan receive an advance replacement before returning the faulty unit.
