-- 414 down: restore the 171-era empty synonym sets on the four conditions.

UPDATE taxonomy_nodes SET synonyms = '[]'::jsonb
 WHERE id IN (
   'condition-new-with-tags',
   'condition-very-good',
   'condition-good',
   'condition-satisfactory'
 );
