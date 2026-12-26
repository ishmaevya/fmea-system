from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.catalog.models import (
    Component,
    Criticality,
    MedicalProduct,
    ProductStatus,
    ProductVariant,
)
from apps.fmea.attachments import save_attachment
from apps.fmea.models import (
    Attachment,
    DependencyType,
    FMEAItem,
    FMEARevision,
    ItemSource,
    ItemStatus,
    RevisionStatus,
    RiskDependency,
)

User = get_user_model()

SEED_ASSETS_DIR = Path(__file__).resolve().parents[2] / "seed_assets"


class Command(BaseCommand):
    help = (
        "Наполняет базу демо-данными по увлажнителю дыхательных смесей (анонимизированный вариант)"
    )

    def ensure_seed_image(self, *, product: MedicalProduct, filename: str, user) -> None:
        source = SEED_ASSETS_DIR / filename
        if not source.exists():
            self.stdout.write(self.style.WARNING(f"Seed-изображение не найдено: {filename}"))
            return
        if Attachment.objects.filter(product=product, original_name=filename).exists():
            return

        upload = SimpleUploadedFile(filename, source.read_bytes(), content_type="image/jpeg")
        save_attachment(file=upload, user=user, product=product)
        self.stdout.write(
            self.style.SUCCESS(f"Изображение добавлено: {product.code} -> {filename}")
        )

    @transaction.atomic
    def handle(self, *args, **options):
        self.stdout.write("Создание демо-данных FMEA для увлажнителя дыхательных смесей...")

        user, _ = User.objects.get_or_create(
            email="engineer@bmstu.ru",
            defaults={
                "full_name": "Ишмаев Я.Д.",
                "role": "engineer",
                "position": "Инженер-конструктор",
                "is_active": True,
            },
        )
        user.set_password("Pass12345!")
        user.position = "Инженер-конструктор"
        user.save()

        quality, _ = User.objects.get_or_create(
            email="quality@bmstu.ru",
            defaults={
                "full_name": "Менеджер по качеству",
                "role": "quality",
                "position": "Инженер по качеству",
                "is_active": True,
            },
        )
        quality.set_password("Pass12345!")
        quality.position = "Инженер по качеству"
        quality.save()

        admin, _ = User.objects.get_or_create(
            email="admin@bmstu.ru",
            defaults={
                "full_name": "Администратор",
                "role": "admin",
                "position": "Администратор",
                "is_staff": True,
                "is_superuser": True,
                "is_active": True,
            },
        )
        admin.set_password("Pass12345!")
        admin.role = "admin"
        admin.is_staff = True
        admin.is_superuser = True
        admin.is_active = True
        admin.save()

        product, created = MedicalProduct.objects.get_or_create(
            code="HUM-001",
            defaults={
                "name": "Увлажнитель дыхательных смесей",
                "manufacturer": "",
                "tu_code": "",
                "description": "Демонстрационный пример изделия для отработки методики FMEA.",
                "status": ProductStatus.ACTIVE,
                "created_by": user,
            },
        )
        if created:
            self.stdout.write(self.style.SUCCESS(f"Создано изделие: {product.code}"))
        else:
            self.stdout.write(f"Изделие уже существует: {product.code}")
            product.name = "Увлажнитель дыхательных смесей"
            product.manufacturer = ""
            product.tu_code = ""
            product.description = "Демонстрационный пример изделия для отработки методики FMEA."
            product.save()


        self.ensure_seed_image(product=product, filename="HUM-001.jpg", user=user)

        variant_std, _ = ProductVariant.objects.get_or_create(
            product=product,
            code="V-01",
            defaults={
                "name": "Исполнение 1",
                "settings": {
                    "output_temperature_c": [28, 38],
                    "humidity_percent": [50, 75, 100],
                    "flow_l_min": [2, 50],
                    "warmup_min": 20,
                    "chamber_volume_ml": 150,
                    "ip_rating": "IPX1",
                },
                "is_default": True,
            },
        )
        if variant_std.name != "Исполнение 1":
            variant_std.name = "Исполнение 1"
            variant_std.save()

        variant_01, _ = ProductVariant.objects.get_or_create(
            product=product,
            code="V-02",
            defaults={
                "name": "Исполнение 2",
                "settings": {
                    "flow_l_min": [2, 50],
                    "warmup_min": 20,
                    "chamber_volume_ml": 150,
                    "ip_rating": "IPX1",
                },
                "is_default": False,
            },
        )
        if variant_01.name != "Исполнение 2":
            variant_01.name = "Исполнение 2"
            variant_01.save()
        self.stdout.write("Исполнения созданы/обновлены")

        components_data = [
            ("BU", "Блок управления", "Электронный", Criticality.CRITICAL, None),
            ("PANEL", "Панель индикации и управления", "Электронный", Criticality.HIGH, "BU"),
            ("HEATER", "Нагреватель воды", "Электрический", Criticality.CRITICAL, "BU"),
            ("THERMOSTAT", "Термостат защиты", "Электрический", Criticality.CRITICAL, "HEATER"),
            (
                "SENSOR_TH",
                "Датчик температуры/влажности",
                "Электронный",
                Criticality.CRITICAL,
                None,
            ),
            ("SENSOR_CONN", "Разъём датчика", "Электрический", Criticality.MEDIUM, "SENSOR_TH"),
            ("CHAMBER", "Камера увлажнителя", "Механический", Criticality.HIGH, None),
            ("CHAMBER_BASE", "Основание камеры", "Механический", Criticality.HIGH, "CHAMBER"),
            ("AUTOFILL", "Система автозаполнения", "Механический", Criticality.MEDIUM, "CHAMBER"),
            ("POWER_CABLE", "Кабель питания", "Электрический", Criticality.HIGH, "BU"),
            (
                "HEATER_ADAPTER",
                "Адаптер нагревательного провода",
                "Электрический",
                Criticality.MEDIUM,
                None,
            ),
            ("CIRCUIT", "Дыхательный контур", "Аксессуар", Criticality.HIGH, "HEATER_ADAPTER"),
            ("BRACKET", "Кронштейн", "Механический", Criticality.LOW, None),
            ("THERMOMETER", "Термометр", "Механический", Criticality.LOW, None),
            ("VENTS", "Вентиляционные отверстия", "Механический", Criticality.MEDIUM, "BU"),
            ("HOUSING", "Корпус", "Механический", Criticality.LOW, "BU"),
            ("LIMIT_BTN", "Кнопка-ограничитель", "Механический", Criticality.LOW, "PANEL"),
            ("POWER_BTN", "Кнопка включения", "Электрический", Criticality.LOW, "PANEL"),
            ("TEST_CONN", "Разъём для тестирования", "Электрический", Criticality.LOW, "BU"),
        ]
        comp_map = {}
        for code, name, ctype, crit, parent_code in components_data:
            parent = comp_map.get(parent_code) if parent_code else None
            comp, _ = Component.objects.get_or_create(
                product=product,
                code=code,
                defaults={
                    "name": name,
                    "component_type": ctype,
                    "criticality": crit,
                    "parent": parent,
                    "variant": None,
                    "is_active": True,
                },
            )
            comp.name = name
            comp.component_type = ctype
            comp.criticality = crit
            comp.parent = parent
            comp.save()
            comp_map[code] = comp
        self.stdout.write("Компоненты обновлены")

        revision, created = FMEARevision.objects.get_or_create(
            product=product,
            variant=variant_std,
            version="1.0",
            defaults={
                "status": RevisionStatus.DRAFT,
                "created_by": user,
                "change_reason": "Демонстрационная ревизия для отработки методики FMEA",
            },
        )
        revision.change_reason = "Демонстрационная ревизия для отработки методики FMEA"
        revision.save()
        if created:
            self.stdout.write(self.style.SUCCESS(f"Создана ревизия: {revision}"))
        else:
            self.stdout.write(f"Ревизия обновлена: {revision}")

        items_data = [
            (
                "HEATER",
                "Перегрев нагревательного элемента",
                "Отказ термостата защиты или регулятора нагрева",
                "Перегрев смеси, риск ожога дыхательных путей",
                9,
                4,
                4,
                "Анализ функциональных отказов",
                "Проверка термостата защиты. Контроль работоспособности системы",
            ),
            (
                "THERMOSTAT",
                "Отказ термостата защиты",
                "Заклинивание или нарушение контакта термостата",
                "Потеря тепловой защиты",
                10,
                3,
                4,
                "Анализ функциональных отказов",
                "Периодическая проверка работоспособности термостата",
            ),
            (
                "SENSOR_TH",
                "Разрыв цепи датчика температуры/влажности",
                "Механическое повреждение кабеля или разъёма",
                "Переход в аварийный режим, потеря контроля",
                9,
                4,
                3,
                "Анализ функциональных отказов",
                "Контроль целостности кабеля и разъёма, замена при повреждении",
            ),
            (
                "SENSOR_TH",
                "Дрейф показаний датчика",
                "Старение элемента, воздействие конденсата",
                "Некорректное регулирование",
                8,
                4,
                5,
                "Анализ функциональных отказов",
                "Проверка соответствия параметров при контроле",
            ),
            (
                "SENSOR_CONN",
                "Неплотный контакт в разъёме",
                "Окисление контактов",
                "Ложные срабатывания, потеря контроля",
                7,
                4,
                4,
                "Анализ функциональных отказов",
                "Проверка надёжности контактов",
            ),
            (
                "CHAMBER",
                "Переполнение камеры",
                "Ошибка пользователя",
                "Затекание воды в контур",
                9,
                5,
                4,
                "Анализ функциональных отказов",
                "Соблюдение уровня заполнения, контроль конденсата",
            ),
            (
                "CHAMBER",
                "Дефект камеры при обработке",
                "Износ, несоблюдение режима обработки",
                "Разгерметизация",
                8,
                4,
                4,
                "Анализ функциональных отказов",
                "Осмотр перед использованием",
            ),
            (
                "AUTOFILL",
                "Нарушение работы системы автозаполнения",
                "Засорение, износ уплотнений",
                "Снижение влажности смеси",
                7,
                4,
                5,
                "Анализ функциональных отказов",
                "Осмотр уплотнений",
            ),
            (
                "HEATER_ADAPTER",
                "Повреждение нагревательного провода",
                "Перегиб, перетирание",
                "Потеря подогрева, риск повреждения",
                8,
                4,
                4,
                "Анализ функциональных отказов",
                "Осмотр изоляции, контроль параметров",
            ),
            (
                "CIRCUIT",
                "Применение неразрешённого контура",
                "Несоблюдение комплектации",
                "Снижение безопасности",
                7,
                4,
                5,
                "Анализ функциональных отказов",
                "Контроль комплектности",
            ),
            (
                "POWER_CABLE",
                "Повреждение изоляции сетевого кабеля",
                "Механическое воздействие",
                "Опасность поражения электрическим током",
                10,
                3,
                4,
                "Общие требования электробезопасности",
                "Визуальный осмотр, запрет повреждённых кабелей",
            ),
            (
                "BU",
                "Нарушение электробезопасности",
                "Ослабление контактов заземления",
                "Превышение токов утечки",
                9,
                3,
                3,
                "Общие требования электробезопасности",
                "Периодический контроль параметров электробезопасности",
            ),
            (
                "BU",
                "Отказ платы управления",
                "Сбой элементов, помехи",
                "Нарушение регулирования, сбой сигнализации",
                8,
                3,
                4,
                "Анализ функциональных отказов",
                "Проверка работоспособности при контроле",
            ),
            (
                "PANEL",
                "Отказ звуковой сигнализации",
                "Неисправность излучателя",
                "Пропуск аварийного извещения",
                10,
                2,
                3,
                "Анализ функциональных отказов",
                "Проверка сигнализации при контроле",
            ),
            (
                "HOUSING",
                "Проникновение жидкости на корпус",
                "Пролив воды",
                "Короткое замыкание",
                9,
                3,
                4,
                "Анализ функциональных отказов",
                "Исключить попадание жидкости, немедленно отключить при заливе",
            ),
            (
                "VENTS",
                "Загрязнение вентиляционных отверстий",
                "Пыль",
                "Перегрев электронных узлов",
                6,
                4,
                5,
                "Анализ функциональных отказов",
                "Проверка чистоты при техническом осмотре",
            ),
            (
                "THERMOMETER",
                "Неверные показания термометра",
                "Загрязнение, повреждение",
                "Пропуск перегрева",
                8,
                3,
                5,
                "Анализ функциональных отказов",
                "Соблюдение правил обработки, осмотр при контроле",
            ),
            (
                "LIMIT_BTN",
                "Отказ кнопки-ограничителя",
                "Износ",
                "Неплотная фиксация",
                6,
                4,
                5,
                "Анализ функциональных отказов",
                "Проверка фиксации при подготовке",
            ),
            (
                "HEATER",
                "Отсутствие потока при нагреве",
                "Неисправен нагреватель",
                "Переход в аварийный режим",
                8,
                4,
                4,
                "Анализ функциональных отказов",
                "Контроль параметров потока",
            ),
            (
                "CHAMBER",
                "Использование недопустимых средств обработки",
                "Применение агрессивных веществ",
                "Повреждение полимерных деталей",
                7,
                4,
                5,
                "Анализ функциональных отказов",
                "Соблюдение рекомендаций по обработке",
            ),
        ]

        created_count = 0
        for comp_code, fmode, cause, effect, sev, occ, det, ref, action in items_data:
            comp = comp_map[comp_code]
            item, c = FMEAItem.objects.get_or_create(
                revision=revision,
                component=comp,
                failure_mode=fmode,
                defaults={
                    "failure_cause": cause,
                    "failure_effect": effect,
                    "severity": sev,
                    "occurrence": occ,
                    "detection": det,
                    "recommended_action": action,
                    "status": ItemStatus.OPEN,
                    "source": ItemSource.MANUAL,
                    "source_reference": ref,
                    "created_by": user,
                },
            )
            if c:
                created_count += 1
            else:
                item.source_reference = ref
                item.save()
        self.stdout.write(self.style.SUCCESS(f"Обновлено/создано пунктов FMEA: {created_count}"))

        all_items = {
            (item.component.code, item.failure_mode): item
            for item in FMEAItem.objects.filter(revision=revision).select_related("component")
        }

        def it(code, mode):
            return all_items.get((code, mode))

        deps = [
            (
                it("THERMOSTAT", "Отказ термостата защиты"),
                it("HEATER", "Перегрев нагревательного элемента"),
                DependencyType.CAUSES,
                "Потеря термозащиты приводит к перегреву нагревателя",
            ),
            (
                it("SENSOR_TH", "Разрыв цепи датчика температуры/влажности"),
                it("HEATER", "Перегрев нагревательного элемента"),
                DependencyType.AFFECTS,
                "Потеря обратной связи ухудшает контроль температуры нагревателя",
            ),
            (
                it("CHAMBER", "Переполнение камеры"),
                it("HOUSING", "Проникновение жидкости на корпус"),
                DependencyType.CAUSES,
                "Перелив воды из камеры приводит к затеканию в корпус",
            ),
            (
                it("THERMOSTAT", "Отказ термостата защиты"),
                it("POWER_CABLE", "Повреждение изоляции сетевого кабеля"),
                DependencyType.CAUSES,
                "Тепловой пробой изоляции кабеля при перегреве из-за отказа термозащиты",
            ),
            (
                it("VENTS", "Загрязнение вентиляционных отверстий"),
                it("HEATER", "Перегрев нагревательного элемента"),
                DependencyType.CAUSES,
                "Нарушение вентиляции ухудшает охлаждение и приводит к перегреву",
            ),
            (
                it("SENSOR_TH", "Дрейф показаний датчика"),
                it("HEATER", "Перегрев нагревательного элемента"),
                DependencyType.AFFECTS,
                "Некорректные показания датчика приводят к неправильному управлению нагревом",
            ),
            (
                it("SENSOR_CONN", "Неплотный контакт в разъёме"),
                it("SENSOR_TH", "Разрыв цепи датчика температуры/влажности"),
                DependencyType.CAUSES,
                "Неплотный контакт в разъёме приводит к обрыву цепи датчика",
            ),
            (
                it("AUTOFILL", "Нарушение работы системы автозаполнения"),
                it("HEATER", "Отсутствие потока при нагреве"),
                DependencyType.CAUSES,
                "Сбой автозаполнения приводит к отсутствию потока воды через нагреватель",
            ),
            (
                it("HEATER", "Отсутствие потока при нагреве"),
                it("HEATER", "Перегрев нагревательного элемента"),
                DependencyType.CAUSES,
                "Работа нагревателя без потока воды вызывает перегрев",
            ),
            (
                it("HEATER", "Перегрев нагревательного элемента"),
                it("HEATER_ADAPTER", "Повреждение нагревательного провода"),
                DependencyType.CAUSES,
                "Перегрев нагревателя повреждает провод и изоляцию адаптера",
            ),
            (
                it("POWER_CABLE", "Повреждение изоляции сетевого кабеля"),
                it("BU", "Нарушение электробезопасности"),
                DependencyType.CAUSES,
                "Повреждение изоляции кабеля создаёт риск поражения электрическим током",
            ),
            (
                it("HOUSING", "Проникновение жидкости на корпус"),
                it("BU", "Нарушение электробезопасности"),
                DependencyType.CAUSES,
                "Затекание жидкости на корпус и внутрь устройства создаёт электрический риск",
            ),
            (
                it("BU", "Нарушение электробезопасности"),
                it("BU", "Отказ платы управления"),
                DependencyType.CAUSES,
                "Электрическое повреждение при нарушении электробезопасности выводит плату из строя",
            ),
            (
                it("BU", "Отказ платы управления"),
                it("PANEL", "Отказ звуковой сигнализации"),
                DependencyType.CAUSES,
                "Отказ платы управления приводит к потере звуковой сигнализации",
            ),
        ]
        deps_created = 0
        for src, tgt, rel, desc in deps:
            if src and tgt and src != tgt:
                _, c = RiskDependency.objects.get_or_create(
                    revision=revision,
                    source_item=src,
                    target_item=tgt,
                    relation_type=rel,
                    defaults={"description": desc},
                )
                if c:
                    deps_created += 1
        self.stdout.write(self.style.SUCCESS(f"Связи рисков: {deps_created}"))

        self.stdout.write(self.style.SUCCESS("Seed выполнен (анонимизированный)."))

        # =====================================================================
        # VENT-001: Аппарат респираторной поддержки (обезличенный)
        # =====================================================================
        vent_product, vent_created = MedicalProduct.objects.get_or_create(
            code="VENT-001",
            defaults={
                "name": "Аппарат респираторной поддержки",
                "manufacturer": "",
                "tu_code": "",
                "description": "Обезличенный демо-образец: аппарат респираторной поддержки дыхания новорожденных (CPAP/газовая смесь).",
                "status": ProductStatus.ACTIVE,
                "created_by": user,
            },
        )
        if vent_created:
            self.stdout.write(self.style.SUCCESS(f"Создано изделие: {vent_product.code}"))
        else:
            self.stdout.write(f"Изделие уже существует: {vent_product.code}")

        vent_revision, _ = FMEARevision.objects.get_or_create(
            product=vent_product,
            version="1.0",
            defaults={
                "status": RevisionStatus.DRAFT,
                "created_by": user,
                "change_reason": "Демо-ревизия для оценки рисков.",
            },
        )

        vent_components_data = [
            ("MIX", "Смеситель-монитор газовой смеси", "Контур подачи", Criticality.CRITICAL, None),
            ("FLOW", "Генератор потока и клапан давления", "Контур подачи", Criticality.CRITICAL, "MIX"),
            ("HUM", "Модуль подогрева и увлажнения", "Контур пациента", Criticality.HIGH, None),
            ("HEAT", "Нагреватель увлажнителя", "Контур пациента", Criticality.CRITICAL, "HUM"),
            ("PAT", "Контур пациента и канюля", "Расходный контур", Criticality.HIGH, None),
            ("GAS", "Газовые линии подачи", "Контур подачи", Criticality.HIGH, None),
            ("O2S", "Модуль контроля кислорода", "Контроль", Criticality.HIGH, None),
            ("PWR", "Блок питания и сетевой адаптер", "Электропитание", Criticality.HIGH, None),
            ("CTRL", "Контроллер и сигнализация", "Управление", Criticality.CRITICAL, "MIX"),
            ("BODY", "Корпус и монтажные элементы", "Конструкция", Criticality.LOW, None),
        ]
        vent_comp = {}
        for code, name, ctype, crit, parent_code in vent_components_data:
            parent = vent_comp.get(parent_code) if parent_code else None
            comp, _ = Component.objects.get_or_create(
                product=vent_product,
                code=code,
                defaults={"name": name, "component_type": ctype, "criticality": crit, "parent": parent, "is_active": True},
            )
            comp.name = name; comp.component_type = ctype; comp.criticality = crit; comp.parent = parent; comp.save()
            vent_comp[code] = comp

        vent_items = [
            ("MIX","Некорректное соотношение газов","Сбой калибровки или износ дозирующего узла","Подача гипоксической или гипероксической смеси",9,4,4,"Контроль состава смеси","Проверка калибровки, независимый контроль O2"),
            ("MIX","Потеря герметичности смесителя","Износ уплотнений/соединений","Снижение давления и утечка смеси",7,4,3,"Контроль давления","Проверка герметичности перед использованием"),
            ("FLOW","Превышение давления в контуре","Отказ клапана ограничения давления","Баротравма дыхательных путей пациента",10,2,4,"Ограничение давления","Проверка аварийного клапана, дублирующий манометр"),
            ("FLOW","Падение давления CPAP","Разрегулировка/засорение генератора потока","Апноэ, потеря респираторной поддержки",9,4,3,"Контроль CPAP","Проверка расхода и давления на старте"),
            ("HUM","Недостаточное увлажнение","Пустая/неправильно установлена камера","Пересыхание слизистой, сгущение секрета",6,5,3,"Контроль увлажнения","Контроль уровня воды и сборки камеры"),
            ("HEAT","Перегрев увлажнителя","Отказ терморегулятора нагревателя","Термическое повреждение дыхательных путей",9,3,4,"Защита от перегрева","Независимый термостат отключения, контроль температуры"),
            ("HEAT","Недогрев газовой смеси","Деградация нагревателя или плохой контакт","Конденсат в контуре, охлаждение пациента",6,4,4,"Контроль температуры","Проверка нагрева на прогреве"),
            ("PAT","Разгерметизация канюли","Неподходящий размер или смещение","Потеря давления CPAP, утечка",6,6,2,"Контроль интерфейса","Подбор размера, фиксация и визуальный контроль"),
            ("PAT","Перекрытие контура конденсатом","Скопление влаги в трубках","Рост сопротивления, нарушение вентиляции",7,5,3,"Контроль контура","Дренаж конденсата, правильная трассировка"),
            ("GAS","Перекрытие газовой линии","Перегиб шланга или засорение фильтра","Прекращение подачи газа",9,3,3,"Контроль подачи газа","Проверка шлангов/фильтров, контроль расхода"),
            ("GAS","Неправильное подключение линий","Ошибка сборки при подготовке","Подача неверной газовой смеси",8,3,4,"Контроль сборки","Маркировка разъемов, проверка по чек-листу"),
            ("O2S","Дрейф показаний кислорода","Старение/загрязнение сенсора","Неверная коррекция FiO2",8,4,5,"Контроль датчика O2","Калибровка и замена сенсора по регламенту"),
            ("O2S","Отказ датчика кислорода","Обрыв цепи/выход элемента из строя","Отсутствие контроля состава смеси",8,3,3,"Контроль датчика O2","Самодиагностика, сигнализация отказа"),
            ("PWR","Потеря сетевого питания","Обрыв кабеля/отключение питания","Остановка аппарата",9,3,2,"Контроль питания","Индикация питания, использование ИБП"),
            ("PWR","Нестабильное выходное напряжение","Неисправность адаптера","Сбои электроники и нагревателя",7,3,4,"Контроль питания","Проверка адаптера, защита по напряжению"),
            ("CTRL","Сбой контроллера управления","Помехи/дефект ПО/электроники","Некорректные режимы подачи и сигнализации",8,2,4,"Самодиагностика","Watchdog, самотест при включении"),
            ("CTRL","Отказ звуковой сигнализации","Неисправность звукового излучателя/цепи","Персонал не узнает об аварии",9,2,4,"Контроль сигнализации","Проверка сигнализации при старте, дублирование индикацией"),
            ("BODY","Нарушение фиксации модулей","Износ креплений/стойки","Смещение контуров, утечки/падение узлов",5,3,4,"Контроль креплений","Осмотр креплений и стойки при ТО"),
        ]
        vent_item_map = {}
        for code,fmode,cause,effect,sev,occ,det,ref,action in vent_items:
            item,_ = FMEAItem.objects.get_or_create(
                revision=vent_revision, component=vent_comp[code], failure_mode=fmode,
                defaults={"failure_cause":cause,"failure_effect":effect,"severity":sev,"occurrence":occ,"detection":det,
                          "recommended_action":action,"status":ItemStatus.OPEN,"source":ItemSource.MANUAL,
                          "source_reference":ref,"created_by":user})
            vent_item_map[(code,fmode)] = item

        vent_deps = [
            (("O2S","Дрейф показаний кислорода"), ("MIX","Некорректное соотношение газов"), DependencyType.CAUSES, "Дрейф датчика приводит к неверной регулировке смеси"),
            (("O2S","Отказ датчика кислорода"), ("MIX","Некорректное соотношение газов"), DependencyType.CAUSES, "Без контроля O2 смесь может выйти за пределы"),
            (("GAS","Перекрытие газовой линии"), ("FLOW","Падение давления CPAP"), DependencyType.CAUSES, "Недостаток подачи газа снижает давление"),
            (("GAS","Неправильное подключение линий"), ("MIX","Некорректное соотношение газов"), DependencyType.CAUSES, "Ошибка подключения нарушает состав смеси"),
            (("FLOW","Падение давления CPAP"), ("PAT","Разгерметизация канюли"), DependencyType.AFFECTS, "Снижение давления усиливает влияние утечек интерфейса"),
            (("HUM","Недостаточное увлажнение"), ("PAT","Перекрытие контура конденсатом"), DependencyType.AFFECTS, "Нарушение увлажнения/температуры ведет к проблемам в контуре"),
            (("HEAT","Недогрев газовой смеси"), ("PAT","Перекрытие контура конденсатом"), DependencyType.CAUSES, "Недогрев способствует конденсации в трубках"),
            (("HEAT","Перегрев увлажнителя"), ("HUM","Недостаточное увлажнение"), DependencyType.AFFECTS, "Аварийное отключение нагрева ухудшает увлажнение"),
            (("PWR","Потеря сетевого питания"), ("CTRL","Сбой контроллера управления"), DependencyType.CAUSES, "Потеря питания останавливает управление"),
            (("PWR","Нестабильное выходное напряжение"), ("CTRL","Сбой контроллера управления"), DependencyType.CAUSES, "Нестабильное питание вызывает сбои контроллера"),
            (("CTRL","Сбой контроллера управления"), ("FLOW","Превышение давления в контуре"), DependencyType.AFFECTS, "Сбой управления может нарушить регулирование давления"),
            (("CTRL","Отказ звуковой сигнализации"), ("PWR","Потеря сетевого питания"), DependencyType.AFFECTS, "При потере питания отсутствие сигнализации критично для персонала"),
            (("BODY","Нарушение фиксации модулей"), ("GAS","Перекрытие газовой линии"), DependencyType.CAUSES, "Смещение узлов приводит к перегибу линий"),
            (("MIX","Потеря герметичности смесителя"), ("FLOW","Падение давления CPAP"), DependencyType.CAUSES, "Утечка в смесителе снижает давление в контуре"),
        ]
        for (sk,sm),(tk,tm),rel,desc in vent_deps:
            s=vent_item_map.get((sk,sm)); t=vent_item_map.get((tk,tm))
            if s and t and s!=t:
                RiskDependency.objects.get_or_create(revision=vent_revision, source_item=s, target_item=t, relation_type=rel, defaults={"description":desc})
        self.stdout.write(self.style.SUCCESS(f"Добавлено изделие {vent_product.code}: {FMEAItem.objects.filter(revision=vent_revision).count()} пунктов FMEA"))


        # =====================================================================
        # DEFIB-001: Дефибриллятор-монитор (обезличенный)
        # =====================================================================
        defib_product, defib_created = MedicalProduct.objects.get_or_create(
            code="DEFIB-001",
            defaults={
                "name": "Дефибриллятор-монитор",
                "manufacturer": "",
                "tu_code": "",
                "description": "Обезличенный демо-образец: наружный автоматический дефибриллятор с мониторингом ЭКГ.",
                "status": ProductStatus.ACTIVE,
                "created_by": user,
            },
        )
        if defib_created:
            self.stdout.write(self.style.SUCCESS(f"Создано изделие: {defib_product.code}"))
        else:
            self.stdout.write(f"Изделие уже существует: {defib_product.code}")

        defib_revision, _ = FMEARevision.objects.get_or_create(
            product=defib_product, version="1.0",
            defaults={"status": RevisionStatus.DRAFT, "created_by": user, "change_reason": "Демо-ревизия для оценки рисков."},
        )

        defib_components_data = [
            ("HV", "Высоковольтный модуль и контур разряда", "Терапевтический контур", Criticality.CRITICAL, None),
            ("CAP", "Конденсаторная батарея накопителя", "Терапевтический контур", Criticality.CRITICAL, "HV"),
            ("BATT", "Аккумуляторная батарея", "Питание", Criticality.CRITICAL, None),
            ("CHARGE", "Модуль заряда и контроля питания", "Питание", Criticality.HIGH, "BATT"),
            ("ECG", "Модуль ЭКГ и анализа ритма", "Мониторинг", Criticality.CRITICAL, None),
            ("LEADS", "Кабель пациента и электроды", "Мониторинг", Criticality.HIGH, "ECG"),
            ("PADS", "Электроды дефибрилляции", "Терапевтический контур", Criticality.CRITICAL, "HV"),
            ("UI", "Дисплей и панель управления", "Управление", Criticality.HIGH, None),
            ("AUDIO", "Громкоговоритель и индикация", "Сигнализация", Criticality.HIGH, None),
            ("PRINT", "Модуль печати/выгрузки ЭКГ", "Документирование", Criticality.LOW, None),
            ("BODY", "Корпус и отсек батареи", "Конструкция", Criticality.LOW, None),
        ]
        defib_comp = {}
        for code,name,ctype,crit,parent_code in defib_components_data:
            parent = defib_comp.get(parent_code) if parent_code else None
            comp,_ = Component.objects.get_or_create(
                product=defib_product, code=code,
                defaults={"name":name,"component_type":ctype,"criticality":crit,"parent":parent,"is_active":True})
            comp.name=name; comp.component_type=ctype; comp.criticality=crit; comp.parent=parent; comp.save()
            defib_comp[code]=comp

        defib_items = [
            ("BATT","Разряд батареи в критический момент","Выработан ресурс или дефект ячеек","Невозможность дефибрилляции и мониторинга",10,3,4,"Ресурс батареи","Контроль ёмкости, замена по регламенту"),
            ("BATT","Падение ёмкости батареи","Старение/неправильный режим зарядки","Сокращение времени работы от батареи",8,4,4,"Ресурс батареи","Проверка ёмкости при ТО, корректный заряд"),
            ("CHARGE","Незаряд батареи","Отказ зарядного модуля/цепи","Прибор не готов к автономной работе",9,2,3,"Контроль заряда","Проверка индикации заряда, резервный модуль"),
            ("CAP","Недостаточный заряд накопителя","Отказ цепи заряда или утечка конденсатора","Подача энергии ниже заданной",10,2,4,"Контроль энергии","Самопроверка заряда перед разрядом"),
            ("HV","Ошибка формы/энергии импульса","Сбой высоковольтного ключа/формообразователя","Неэффективная дефибрилляция, ожоги",10,2,5,"Контроль импульса","Поверка энергии, аппаратный контроль разряда"),
            ("PADS","Плохой контакт электродов","Загрязнение/недостаточное прижатие/сухая кожа","Неэффективный разряд, ожог кожи",9,4,3,"Импеданс пациента","Контроль импеданса, подготовка кожи"),
            ("PADS","Смещение электродов","Неправильная укладка при стрессовой ситуации","Разряд мимо сердца, снижение эффективности",9,3,4,"Позиция электродов","Контроль по схеме, голосовые подсказки"),
            ("ECG","Некорректный анализ ритма","Помехи в сигнале/сбой алгоритма","Ложный или пропущенный разряд",10,2,5,"Анализ ритма","Дублирование ручным режимом, поверка алгоритма"),
            ("ECG","Нет сигнала ЭКГ","Обрыв кабеля/отказ усилителя","Невозможность определения показаний",8,3,3,"Сигнал ЭКГ","Контроль подключения, индикация отказа"),
            ("LEADS","Обрыв кабеля пациента","Механическое повреждение/перегиб","Потеря ЭКГ-сигнала",7,4,3,"Целостность кабеля","Визуальный контроль, резервный кабель"),
            ("UI","Отказ дисплея","Повреждение матрицы/контроллера","Потеря ЭКГ и подсказок оператору",8,2,2,"Отображение","Дублирование голосовыми подсказками"),
            ("UI","Ложное срабатывание сенсорных клавиш","Помехи/неисправность сенсорной панели","Случайный выбор режима/энергии",8,3,4,"Подтверждение команд","Подтверждение критичных действий"),
            ("AUDIO","Отказ голосовых подсказок","Неисправность динамика/усилителя","Оператор не получает инструкций",7,2,3,"Голосовые подсказки","Резервные визуальные подсказки"),
            ("AUDIO","Ложная звуковая сигнализация","Сбой цепи управления/датчика","Отвлечение персонала, тревожная усталость",5,4,4,"Сигнализация","Проверка и настройка порогов"),
            ("PRINT","Отказ печати/выгрузки ЭКГ","Лента/перегрев/сбой интерфейса","Утрата документации ЭКГ",4,4,2,"Документирование","Локальное хранение данных, резервный носитель"),
            ("BODY","Нарушение фиксации батареи","Износ защелки/отсека","Самопроизвольное отключение питания",8,3,3,"Крепление батареи","Проверка фиксации при ТО"),
        ]
        defib_item_map = {}
        for code,fmode,cause,effect,sev,occ,det,ref,action in defib_items:
            item,_ = FMEAItem.objects.get_or_create(
                revision=defib_revision, component=defib_comp[code], failure_mode=fmode,
                defaults={"failure_cause":cause,"failure_effect":effect,"severity":sev,"occurrence":occ,"detection":det,
                          "recommended_action":action,"status":ItemStatus.OPEN,"source":ItemSource.MANUAL,
                          "source_reference":ref,"created_by":user})
            defib_item_map[(code,fmode)] = item

        defib_deps = [
            (("BATT","Разряд батареи в критический момент"),("CAP","Недостаточный заряд накопителя"),DependencyType.CAUSES,"Без питания накопитель не достигает нужной энергии"),
            (("CHARGE","Незаряд батареи"),("BATT","Разряд батареи в критический момент"),DependencyType.CAUSES,"Отсутствие заряда ведет к критическому разряду"),
            (("CHARGE","Незаряд батареи"),("CAP","Недостаточный заряд накопителя"),DependencyType.CAUSES,"Сбой заряда снижает готовность накопителя"),
            (("CAP","Недостаточный заряд накопителя"),("HV","Ошибка формы/энергии импульса"),DependencyType.CAUSES,"Недостаточная энергия искажает форму импульса"),
            (("HV","Ошибка формы/энергии импульса"),("PADS","Плохой контакт электродов"),DependencyType.AFFECTS,"Нестабильный импульс усиливает влияние контакта"),
            (("PADS","Плохой контакт электродов"),("ECG","Некорректный анализ ритма"),DependencyType.CAUSES,"Плохой контакт ухудшает ЭКГ-сигнал"),
            (("PADS","Смещение электродов"),("HV","Ошибка формы/энергии импульса"),DependencyType.AFFECTS,"Неверная укладка снижает эффективность разряда"),
            (("ECG","Нет сигнала ЭКГ"),("ECG","Некорректный анализ ритма"),DependencyType.CAUSES,"Отсутствие сигнала делает анализ невозможным"),
            (("LEADS","Обрыв кабеля пациента"),("ECG","Нет сигнала ЭКГ"),DependencyType.CAUSES,"Обрыв кабеля убирает ЭКГ-сигнал"),
            (("ECG","Некорректный анализ ритма"),("UI","Отказ дисплея"),DependencyType.AFFECTS,"Ошибка анализа делает отображаемые данные недостоверными"),
            (("UI","Отказ дисплея"),("AUDIO","Отказ голосовых подсказок"),DependencyType.AFFECTS,"Потеря визуального канала повышает роль голоса"),
            (("AUDIO","Отказ голосовых подсказок"),("PADS","Смещение электродов"),DependencyType.AFFECTS,"Без подсказок выше риск неправильного наложения"),
            (("BODY","Нарушение фиксации батареи"),("BATT","Разряд батареи в критический момент"),DependencyType.CAUSES,"Разъединение батареи приводит к отказу питания"),
            (("PRINT","Отказ печати/выгрузки ЭКГ"),("ECG","Нет сигнала ЭКГ"),DependencyType.AFFECTS,"Нет сигнала — нечего документировать"),
        ]
        for (sk,sm),(tk,tm),rel,desc in defib_deps:
            s=defib_item_map.get((sk,sm)); t=defib_item_map.get((tk,tm))
            if s and t and s!=t:
                RiskDependency.objects.get_or_create(revision=defib_revision, source_item=s, target_item=t, relation_type=rel, defaults={"description":desc})
        self.stdout.write(self.style.SUCCESS(f"Добавлено изделие {defib_product.code}: {FMEAItem.objects.filter(revision=defib_revision).count()} пунктов FMEA"))


        # =====================================================================
        # PULSE-001: Пульсоксиметр (обезличенный)
        # =====================================================================
        pulse_product, pulse_created = MedicalProduct.objects.get_or_create(
            code="PULSE-001",
            defaults={
                "name": "Пульсоксиметр",
                "manufacturer": "",
                "tu_code": "",
                "description": "Обезличенный демо-образец: пульсоксиметр для неинвазивного измерения SpO2 и частоты пульса.",
                "status": ProductStatus.ACTIVE,
                "created_by": user,
            },
        )
        if pulse_created:
            self.stdout.write(self.style.SUCCESS(f"Создано изделие: {pulse_product.code}"))
        else:
            self.stdout.write(f"Изделие уже существует: {pulse_product.code}")

        pulse_revision, _ = FMEARevision.objects.get_or_create(
            product=pulse_product, version="1.0",
            defaults={"status": RevisionStatus.DRAFT, "created_by": user, "change_reason": "Демо-ревизия для оценки рисков."},
        )

        pulse_components_data = [
            ("MOD", "Блок измерения и индикации", "Измерение", Criticality.CRITICAL, None),
            ("ALG", "Модуль обработки сигнала и алгоритмов SpO2/PI/SQ", "ПО", Criticality.CRITICAL, "MOD"),
            ("SENSOR", "Датчик SpO2", "Интерфейс пациента", Criticality.CRITICAL, None),
            ("CABLE", "Кабель/разъём датчика", "Соединение", Criticality.HIGH, "SENSOR"),
            ("PWR", "Модуль питания и аккумулятор", "Питание", Criticality.HIGH, None),
            ("ALARM", "Панель управления и звуковая сигнализация", "Сигнализация", Criticality.HIGH, None),
            ("USB", "Кабель/интерфейс передачи данных", "Передача данных", Criticality.LOW, None),
            ("BODY", "Корпус и подставка", "Конструкция", Criticality.LOW, None),
        ]
        pulse_comp = {}
        for code,name,ctype,crit,parent_code in pulse_components_data:
            parent = pulse_comp.get(parent_code) if parent_code else None
            comp,_ = Component.objects.get_or_create(
                product=pulse_product, code=code,
                defaults={"name":name,"component_type":ctype,"criticality":crit,"parent":parent,"is_active":True})
            comp.name=name; comp.component_type=ctype; comp.criticality=crit; comp.parent=parent; comp.save()
            pulse_comp[code]=comp

        pulse_items = [
            ("SENSOR","Заниженные показания SpO2","Плохой контакт, низкая перфузия, холодные конечности","Ложная тревога гипоксемии, избыточные вмешательства",5,5,3,"Качество сигнала","Контроль PI, подогрев/перемещение датчика"),
            ("SENSOR","Завышенные показания SpO2","Внешняя засветка или смещение датчика","Пропуск реальной гипоксемии",9,3,4,"Качество сигнала","Защита от света, контроль шкалы SQ"),
            ("SENSOR","Повреждение кожи пациента","Длительное ношение датчика на одном месте","Раздражение/мацерация кожи",6,4,3,"Интерфейс пациента","Ротация места установки"),
            ("CABLE","Обрыв кабеля датчика","Механическое повреждение/перегиб","Потеря сигнала SpO2",8,4,3,"Целостность кабеля","Визуальный контроль, резервный кабель"),
            ("CABLE","Плохой контакт разъёма","Окисление/неплотное соединение","Периодическая потеря измерений",7,4,4,"Разъём датчика","Проверка соединения, чистка контактов"),
            ("MOD","Отказ индикации/дисплея","Дефект дисплея/контроллера","Невозможность считывания SpO2 и пульса",8,2,2,"Отображение","Дублирование звуковой индикацией, замена блока"),
            ("ALG","Ошибка расчёта SpO2 по артефактам","Движения пациента/электромагнитные помехи","Неверные показания и решения врача",9,3,4,"Алгоритм обработки","Фильтрация артефактов, контроль достоверности SQ"),
            ("ALG","Отказ расчёта PI/SQ","Сбой алгоритма или калибровки","Нет оценки качества сигнала и перфузии",6,3,4,"Качество сигнала","Проверка шкал при самотесте"),
            ("PWR","Потеря сетевого питания","Отключение/обрыв кабеля","Остановка мониторинга",8,3,2,"Питание","Индикация питания, ИБП"),
            ("PWR","Истощение аккумулятора","Старение/неполный заряд","Сокращение времени работы",6,4,4,"Аккумулятор","Проверка ёмкости, регламент замены"),
            ("ALARM","Отказ звуковой сигнализации","Неисправность динамика/цепи","Персонал не получает оповещение о критическом SpO2",9,2,4,"Сигнализация","Регулярная проверка, световая индикация"),
            ("ALARM","Ложные тревоги","Неверные пороги/артефакты","Тревожная усталость персонала",5,5,3,"Пороги тревог","Настройка порогов, подтверждение сигналов"),
            ("USB","Потеря связи с ПК","Обрыв кабеля/сбой драйвера","Невозможность выгрузки данных",3,3,2,"Передача данных","Локальное хранение, резервный кабель"),
            ("BODY","Нестабильная установка на подставке","Износ крепления","Падение/повреждение прибора",4,3,4,"Крепление","Проверка подставки при ТО"),
        ]
        pulse_item_map = {}
        for code,fmode,cause,effect,sev,occ,det,ref,action in pulse_items:
            item,_ = FMEAItem.objects.get_or_create(
                revision=pulse_revision, component=pulse_comp[code], failure_mode=fmode,
                defaults={"failure_cause":cause,"failure_effect":effect,"severity":sev,"occurrence":occ,"detection":det,
                          "recommended_action":action,"status":ItemStatus.OPEN,"source":ItemSource.MANUAL,
                          "source_reference":ref,"created_by":user})
            pulse_item_map[(code,fmode)] = item

        pulse_deps = [
            (("SENSOR","Заниженные показания SpO2"),("ALG","Ошибка расчёта SpO2 по артефактам"),DependencyType.CAUSES,"Плохой контакт даёт артефакты расчёта"),
            (("SENSOR","Завышенные показания SpO2"),("ALG","Ошибка расчёта SpO2 по артефактам"),DependencyType.CAUSES,"Засветка искажает оптический сигнал"),
            (("SENSOR","Завышенные показания SpO2"),("ALARM","Ложные тревоги"),DependencyType.AFFECTS,"Искажение сигнала провоцирует ложные тревоги/пропуск"),
            (("CABLE","Обрыв кабеля датчика"),("SENSOR","Заниженные показания SpO2"),DependencyType.CAUSES,"Обрыв приводит к потере/искажению сигнала"),
            (("CABLE","Плохой контакт разъёма"),("SENSOR","Заниженные показания SpO2"),DependencyType.CAUSES,"Контакт даёт нестабильные показания"),
            (("MOD","Отказ индикации/дисплея"),("ALARM","Отказ звуковой сигнализации"),DependencyType.AFFECTS,"При отказе экрана звук — единственный канал оповещения"),
            (("ALG","Ошибка расчёта SpO2 по артефактам"),("ALARM","Ложные тревоги"),DependencyType.CAUSES,"Ошибки алгоритма создают ложные тревоги"),
            (("ALG","Отказ расчёта PI/SQ"),("ALG","Ошибка расчёта SpO2 по артефактам"),DependencyType.CAUSES,"Без оценки качества растёт риск ошибки SpO2"),
            (("PWR","Потеря сетевого питания"),("MOD","Отказ индикации/дисплея"),DependencyType.CAUSES,"Потеря питания останавливает индикацию"),
            (("PWR","Истощение аккумулятора"),("PWR","Потеря сетевого питания"),DependencyType.AFFECTS,"Разряженный аккумулятор усугубляет потерю сети"),
            (("ALARM","Отказ звуковой сигнализации"),("ALARM","Ложные тревоги"),DependencyType.AFFECTS,"Отказ/сбой сигнализации нарушает оповещение"),
            (("USB","Потеря связи с ПК"),("MOD","Отказ индикации/дисплея"),DependencyType.AFFECTS,"Потеря выгрузки не влияет на измерение, но ухудшает документирование"),
            (("BODY","Нестабильная установка на подставке"),("CABLE","Обрыв кабеля датчика"),DependencyType.CAUSES,"Падение блока повреждает кабель"),
        ]
        for (sk,sm),(tk,tm),rel,desc in pulse_deps:
            s=pulse_item_map.get((sk,sm)); t=pulse_item_map.get((tk,tm))
            if s and t and s!=t:
                RiskDependency.objects.get_or_create(revision=pulse_revision, source_item=s, target_item=t, relation_type=rel, defaults={"description":desc})
        self.stdout.write(self.style.SUCCESS(f"Добавлено изделие {pulse_product.code}: {FMEAItem.objects.filter(revision=pulse_revision).count()} пунктов FMEA"))

        try:
            from django.core.management import call_command

            call_command("import_incidents")
            self.stdout.write(self.style.SUCCESS("Инциденты импортированы (knowledge)."))
        except Exception as e:
            self.stdout.write(self.style.WARNING(f"Импорт инцидентов пропущен: {e}"))
        self.stdout.write(
            "Пользователи: engineer@bmstu.ru / quality@bmstu.ru / admin@bmstu.ru / Pass12345!"
        )
        self.stdout.write(
            f"Изделие: {product.code} — {product.name}, ревизия: {revision.version}, пунктов: {FMEAItem.objects.filter(revision=revision).count()}"
        )
