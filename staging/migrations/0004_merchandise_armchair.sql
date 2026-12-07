-- Keep prior order snapshots and the fixture foreign key intact.
UPDATE public.products SET status='inactive' WHERE sku='STG-MERCH-CHAIR';

INSERT INTO public.products(sku,name,description,category,price,stock_quantity)
VALUES ('STG-MERCH-SCHOOL-ARMCHAIR','Locally made school armchair',
        'Locally made school seating with an attached writing surface.',
        'School furniture',35.00,10)
ON CONFLICT (sku) DO NOTHING;
