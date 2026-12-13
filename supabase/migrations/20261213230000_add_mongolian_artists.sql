-- Хөвөө — шинэ уран бүтээлчид нэмэх
-- Нэр нь аль хэдийн байвал дахин нэмэхгүй (дахин ажиллуулж болно).
-- Зургийг Админ → Уран бүтээлч хэсгээс оруулна.

insert into public.artists (name, bio)
select v.name, v.bio
from (values
  ('Mxrningstar', 'Улаанбаатарын альтернатив, пост-рок хамтлаг. Гоцлол дуучин Аззаягийн бие даасан уран бүтээлээс (өмнө нь Morningstar нэртэй) үүсэлтэй. 2024 оны 10-р сард анхны цомог «Hun»-аа гаргасан.'),
  ('Дотор Хүрээ', null),
  ('Futurama', null),
  ('The Tourists', null)
) as v(name, bio)
where not exists (
  select 1 from public.artists a where lower(a.name) = lower(v.name)
);
