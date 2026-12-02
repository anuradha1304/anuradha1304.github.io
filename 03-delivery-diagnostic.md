# Delivery Delay Diagnostic

## What the Delivery Delay Diagnostic is
A diagnostic analysis of delivery delays across roughly 100,000 orders from the
Olist Brazilian e-commerce dataset. The question it answers is not just how many
orders were late, but where the lateness concentrates and what customers said
about it.

## How the Delivery Delay Diagnostic is built
Three parts. SQL queries to find where delays cluster by seller, region and
product category. A language model to classify the free-text content of customer
reviews, so the complaints can be counted rather than only read. A Power BI
dashboard that puts the operational numbers and the review sentiment side by
side.

## What I learned from the Olist project
That the interesting finding in an operational dataset is usually an interaction
rather than a single variable, and that free-text customer feedback is worth
classifying rather than ignoring.

## Where to find the Delivery Delay Diagnostic
The code is at github.com/anuradha1304/Delivery-Delay-Diagnostic
