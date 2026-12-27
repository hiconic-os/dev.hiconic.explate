package dev.hiconic.explate.demo.wire.space;

import java.math.BigDecimal;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Date;
import java.util.Locale;

import com.braintribe.model.meta.GmMetaModel;
import com.braintribe.model.resource.Resource;
import com.braintribe.model.meta.override.GmEntityTypeOverride;
import com.braintribe.model.processing.meta.cmd.CmdResolver;
import com.braintribe.model.processing.meta.cmd.CmdResolverImpl;
import com.braintribe.model.processing.meta.oracle.BasicModelOracle;
import com.braintribe.wire.api.annotation.Import;
import com.braintribe.wire.api.annotation.Managed;

import dev.hiconic.explate.api.ExplateContract;
import dev.hiconic.explate.api.ExplateFunctionHelp;
import dev.hiconic.explate.api.ExplateUseCaseDefinition;
import dev.hiconic.explate.demo.model.Address;
import dev.hiconic.explate.demo.model.Customer;
import dev.hiconic.explate.demo.model.Greeting;
import dev.hiconic.explate.demo.model.Order;
import dev.hiconic.explate.demo.model.OrderLine;
import dev.hiconic.explate.demo.model.OrderStatus;
import dev.hiconic.explate.demo.model.TravelItinerary;
import dev.hiconic.explate.model.ExplateLocalizedText;
import dev.hiconic.template.api.TemplateFactories;
import dev.hiconic.template.api.MemberFunctionTypes;
import dev.hiconic.template.model.core.MemberFunctionDefinition;
import dev.hiconic.template.api.TemplateDefaults;
import dev.hiconic.template.model.core.TemplateNode;
import dev.hiconic.template.model.meta.PlateScriptDefinition;
import hiconic.rx.module.api.wire.RxModuleContract;

@Managed
public class ExplateDemoRxModuleSpace implements RxModuleContract {
    @Import
    private ExplateContract explate;

    @Override
    public void onDeploy() {
        CmdResolver inputCmd = CmdResolverImpl.create(new BasicModelOracle(Order.T.getModel().getMetaModel())).done();
        CmdResolver expertCmd = CmdResolverImpl.create(new BasicModelOracle(combinedExpertModel())).done();
        var modernFactory = TemplateFactories.html()
                .inputCmdResolver(inputCmd)
                .expertCmdResolver(expertCmd);

        CmdResolver travelCmd = CmdResolverImpl.create(new BasicModelOracle(TravelItinerary.T.getModel().getMetaModel())).done();
        var travelFactory = TemplateFactories.html().inputCmdResolver(travelCmd).expertCmdResolver(expertCmd)
                .defaults(TemplateDefaults.builder().locale(Locale.GERMANY).zone(ZoneId.of("Europe/Berlin")).build());
        explate.registry().register(new ExplateUseCaseDefinition(
                "travel-itinerary", "Travel itinerary", "Explore local and zoned dates, times and date-times in a real itinerary.",
                "calendar", TravelItinerary.T, "html", travelFactory, travelCmd, expertCmd,
                this::exampleItinerary,
                """
                <article>
                  <h1>Reiseplan: ${input.destination}</h1>
                  <p>Reisetag: ${input.travelDay}</p>
                  <p>Boarding (lokale Uhrzeit): ${input.boardingTime}</p>
                  <p>Abflug (lokal): ${input.departureLocal}</p>
                  <p>Buchungsschluss (Zonendatum): ${input.bookingDeadline}</p>
                  <p>Check-in-Schluss (Zonenuhrzeit): ${input.checkInCutoff}</p>
                  <p>Veröffentlicht (Zonendatum und -zeit): ${input.publishedAt}</p>
                  <p>Fünf Tage vor der Reise: ${input.travelDay - TimeSpan{5, ::day}}</p>
                  <p>Formatiert: ${(input.travelDay + TimeSpan{5, ::day}).format("dd.MM.yyyy")}</p>
                </article>
                """.strip(), Map.of(), translations("travel-itinerary")));

        explate.registry().register(new ExplateUseCaseDefinition(
                "sample-order", "Sample order", "Explore a customer, nested address, line items and a demo greeting function.",
                "receipt", Order.T, "html", modernFactory, inputCmd, expertCmd,
                this::exampleOrder,
                """
                <article>
                  <h1>Order ${input.number}</h1>
                  <p>${greeting(input.customer.firstName)}</p>
                  <p>${input.customer.address.street}, ${input.customer.address.city}</p>
                  <p><img src="${input.logo.dataUrl()}" alt="Demo logo" width="48"></p>
                  <ul>
                    <li>%(foreach (const line of input.lines))</li>
                    <li>${line.quantity} × ${line.product}</li>
                    <li>%(end)</li>
                  </ul>
                  <h2>Map entries</h2>
                  <ul>
                    <li>%(foreach (const product, const price of input.prices))</li>
                    <li>${product}: ${price}</li>
                    <li>%(end)</li>
                  </ul>
                </article>
                """.strip(),
                functionHelp("input.customer.firstName", "input.lines"), translations("sample-order")));
        explate.registry().register(new ExplateUseCaseDefinition(
                "modern-language", "PlateScript introduction", "Try expressions, operators, local variables, conditions, and both kinds of loops with one order.",
                "code", Order.T, "html", modernFactory, inputCmd, expertCmd,
                this::exampleOrder,
                """
                <article>
                  <h1>PlateScript: order ${input.number}</h1>
                  <h2>Values and model paths</h2>
                  <p>Customer: ${input.customer.firstName} ${input.customer.lastName}</p>
                  <p>First item: ${input.lines[0].product}</p>
                  <h2>Expressions</h2>
                  <p>Arithmetic and precedence: ${2 + 3 * 4}</p>
                  <p>String composition: ${"Order " + input.number}</p>
                  <p>Condition: ${input.total > 20 ? "High value" : "Standard"}</p>
                  <p>Local constant: ${const bonus = 3; input.total + bonus}</p>
                  <h2>Language loop</h2>
                  <p>%{
                    foreach (const line of input.lines) {
                      emit(line.product);
                      emit(" ");
                    }
                  }</p>
                  <p>%{
                    foreach (const product, const price of input.prices) {
                      emit(product);
                      emit(": ");
                      emit(price);
                      emit(" ");
                    }
                  }</p>
                  <h2>Template loop</h2>
                  <ul>
                    <li>%(foreach (const line of input.lines))</li>
                    <li>${line.quantity} × ${line.product}</li>
                    <li>%(end)</li>
                  </ul>
                </article>
                """.strip(),
                functionHelp("input.customer.firstName", "input.lines"), translations("modern-language")));
        explate.registry().register(new ExplateUseCaseDefinition(
                "visual-order", "Visual order", "Edit a table and a list visually, then repeat their rows and items from the order model.",
                "layout", Order.T, "html", modernFactory, inputCmd, expertCmd,
                this::exampleOrder,
                """
                <article>
                  <h1>Order ${input.number}</h1>
                  <ul>
                    <li>%(foreach (const line of input.lines))</li>
                    <li>${line.quantity} × ${line.product}</li>
                    <li>%(end)</li>
                  </ul>
                </article>
                """.strip(),
                functionHelp("input.customer.firstName", "input.lines"), translations("visual-order"),
                """
                <article>
                  <h1>Order ${input.number}</h1>
                  <p>${input.customer.firstName} ${input.customer.lastName}</p>
                  <table>
                    <thead><tr><th>Product</th><th>Quantity</th></tr></thead>
                    <tbody>
                      <tr><td colspan="2">%(foreach (const line of input.lines))</td></tr>
                      <tr><td>${line.product}</td><td>${line.quantity}</td></tr>
                      <tr><td colspan="2">%(end)</td></tr>
                    </tbody>
                  </table>
                  <ul>
                    <li>%(foreach (const line of input.lines))</li>
                    <li>${line.product}</li>
                    <li>%(end)</li>
                  </ul>
                </article>
                """.strip()));
        explate.registry().register(new ExplateUseCaseDefinition(
                "customer-letter", "Customer letter", "Use the same model from the customer's perspective.",
                "mail", Customer.T, "html", modernFactory, inputCmd, expertCmd,
                () -> exampleOrder().getCustomer(),
                """
                <article>
                  <h1>${greeting(input.firstName)}</h1>
                  <p>${input.firstName} ${input.lastName}</p>
                  <p>${input.address.street}<br>${input.address.city}</p>
                </article>
                """.strip(),
                functionHelp("input.firstName", null), translations("customer-letter")));
        explate.registry().register(new ExplateUseCaseDefinition(
                "line-label", "Line label", "Explore a line item independently of the order.",
                "tag", OrderLine.T, "html", modernFactory, inputCmd, expertCmd,
                () -> exampleOrder().getLines().get(0),
                """
                <article>
                  <h1>${input.product}</h1>
                  <p>Quantity: ${input.quantity}</p>
                  <p>Unit price: ${input.unitPrice}</p>
                </article>
                """.strip(),
                functionHelp("input.product", null), translations("line-label")));
    }

    private List<ExplateLocalizedText> translations(String id) {
        return switch (id) {
            case "travel-itinerary" -> List.of(tr("de", "Reiseplan", "Erkunde lokale und zonengebundene Datums-, Uhrzeit- und Zeitstempelwerte anhand einer Reise."));
            case "modern-language" -> List.of(
                    tr("de", "PlateScript Einführung", "Probiere Ausdrücke, Operatoren, lokale Variablen, Bedingungen und beide Schleifenarten mit einer Bestellung aus."),
                    tr("pt", "Introdução ao PlateScript", "Experimente expressões, operadores, variáveis locais, condições e os dois tipos de ciclos."),
                    tr("ru", "Введение в PlateScript", "Попробуйте выражения, операторы, локальные переменные, условия и два вида циклов."),
                    tr("it", "Introduzione a PlateScript", "Prova espressioni, operatori, variabili locali, condizioni e i due tipi di ciclo."),
                    tr("fr", "Introduction à PlateScript", "Essayez les expressions, opérateurs, variables locales, conditions et les deux types de boucles."),
                    tr("sk", "Úvod do PlateScriptu", "Vyskúšajte výrazy, operátory, lokálne premenné, podmienky a oba typy cyklov."),
                    tr("es", "Introducción a PlateScript", "Prueba expresiones, operadores, variables locales, condiciones y ambos tipos de bucles."));
            case "visual-order" -> List.of(
                    tr("de", "Visuelle Bestellung", "Bearbeite Tabelle und Liste visuell und wiederhole Zeilen und Einträge aus dem Bestellmodell."),
                    tr("pt", "Pedido visual", "Edite a tabela e a lista visualmente e repita linhas e itens do modelo."),
                    tr("ru", "Визуальный заказ", "Редактируйте таблицу и список визуально."),
                    tr("it", "Ordine visuale", "Modifica tabella e lista visivamente e ripeti righe ed elementi."),
                    tr("fr", "Commande visuelle", "Modifiez le tableau et la liste visuellement et répétez leurs éléments."),
                    tr("sk", "Vizuálna objednávka", "Upravte tabuľku a zoznam vizuálne a opakujte ich položky."),
                    tr("es", "Pedido visual", "Edita la tabla y la lista visualmente y repite filas y elementos."));
            case "sample-order" -> List.of(
                    tr("de", "Beispielbestellung", "Erkunde Kunde, Adresse, Positionen und eine Demo-Funktion."),
                    tr("pt", "Pedido de exemplo", "Explore o cliente, a morada, os itens e uma função de demonstração."),
                    tr("ru", "Пример заказа", "Изучите клиента, адрес, позиции и демонстрационную функцию."),
                    tr("it", "Ordine di esempio", "Esplora cliente, indirizzo, righe e una funzione dimostrativa."),
                    tr("fr", "Commande exemple", "Explorez le client, l’adresse, les lignes et une fonction de démonstration."),
                    tr("sk", "Vzorová objednávka", "Preskúmajte zákazníka, adresu, položky a ukážkovú funkciu."),
                    tr("es", "Pedido de ejemplo", "Explora el cliente, la dirección, las líneas y una función de demostración."));
            case "customer-letter" -> List.of(
                    tr("de", "Kundenbrief", "Nutze dasselbe Modell aus Sicht des Kunden."),
                    tr("pt", "Carta ao cliente", "Use o mesmo modelo da perspetiva do cliente."),
                    tr("ru", "Письмо клиенту", "Используйте ту же модель с точки зрения клиента."),
                    tr("it", "Lettera al cliente", "Usa lo stesso modello dal punto di vista del cliente."),
                    tr("fr", "Lettre au client", "Utilisez le même modèle du point de vue du client."),
                    tr("sk", "List zákazníkovi", "Použite ten istý model z pohľadu zákazníka."),
                    tr("es", "Carta al cliente", "Utiliza el mismo modelo desde la perspectiva del cliente."));
            case "line-label" -> List.of(
                    tr("de", "Positionsetikett", "Erkunde eine Bestellposition unabhängig von der Bestellung."),
                    tr("pt", "Etiqueta de item", "Explore um item independentemente do pedido."),
                    tr("ru", "Метка позиции", "Изучите позицию независимо от заказа."),
                    tr("it", "Etichetta riga", "Esplora una riga indipendentemente dall’ordine."),
                    tr("fr", "Étiquette de ligne", "Explorez une ligne indépendamment de la commande."),
                    tr("sk", "Štítok položky", "Preskúmajte položku nezávisle od objednávky."),
                    tr("es", "Etiqueta de línea", "Explora una línea independientemente del pedido."));
            default -> List.of();
        };
    }

    private ExplateLocalizedText tr(String language, String name, String description) {
        ExplateLocalizedText text = ExplateLocalizedText.T.create();
        text.setLanguage(language);
        text.setName(name);
        text.setDescription(description);
        return text;
    }

    private TravelItinerary exampleItinerary() {
        TravelItinerary itinerary = TravelItinerary.T.create();
        itinerary.setDestination("Berlin–Lissabon");
        itinerary.setTravelDay(Date.from(Instant.parse("2026-07-10T00:00:00Z")));
        itinerary.setBoardingTime(Date.from(Instant.parse("1970-01-01T08:15:00Z")));
        itinerary.setDepartureLocal(Date.from(Instant.parse("2026-07-10T09:30:00Z")));
        itinerary.setBookingDeadline(Date.from(Instant.parse("2026-07-05T10:00:00Z")));
        itinerary.setCheckInCutoff(Date.from(Instant.parse("1970-01-01T06:45:00Z")));
        itinerary.setPublishedAt(Date.from(Instant.parse("2026-06-18T14:00:00Z")));
        return itinerary;
    }

    private Map<String, ExplateFunctionHelp> functionHelp(String namePath, String linesPath) {
        Map<String, ExplateFunctionHelp> help = new HashMap<>();
        help.put(Greeting.T.getTypeSignature(), new ExplateFunctionHelp(
                "The demo module supplies this evaluator. It converts the given text into a greeting; it does not change the input.",
                "<p>Hello from the example:</p>\n<p>${greeting(" + namePath + ")}</p>"));
        help.put(dev.hiconic.template.model.core.instr.ForEach.T.getTypeSignature(), new ExplateFunctionHelp(
                "The iterable is evaluated once. Its elements are bound to the named variable inside the block. The variable is not available after end.",
                linesPath == null ? null : "<ul>\n  <li>%(foreach (const line of " + linesPath + "))</li>\n  <li>${line.product}</li>\n  <li>%(end)</li>\n</ul>"));
        help.put(dev.hiconic.template.model.core.vd.Add.T.getTypeSignature(), new ExplateFunctionHelp(
                "Arithmetic addition returns a value. It does not mutate a collection.",
                "<p>Two plus three: ${2 + 3}</p>\n<p>Ten plus five: ${10 + 5}</p>"));
        help.put(dev.hiconic.template.model.core.instr.Add.T.getTypeSignature(), new ExplateFunctionHelp(
                "Collection mutation inserts a value into the target collection. This instruction does not render text directly.", null));
        return help;
    }

    private GmMetaModel combinedExpertModel() {
        GmMetaModel model = GmMetaModel.T.create();
        model.setName("dev.hiconic.explate:demo-experts");
        model.setDependencies(List.of(TemplateNode.T.getModel().getMetaModel(), Greeting.T.getModel().getMetaModel()));
        var oracle = new BasicModelOracle(model);
        var greeting = PlateScriptDefinition.T.create();
        greeting.setSource("\"Hello, \" + input.name + \"!\"");
        addExpert(model, oracle, Greeting.T, greeting);
        MemberFunctionDefinition summary = MemberFunctionDefinition.T.create();
        summary.setFunctionId("demo.order.summary"); summary.setName("summary");
        summary.setReceiverType(MemberFunctionTypes.exact(Order.T.getTypeSignature()));
        summary.setResultType(MemberFunctionTypes.exact("string"));
        summary.setParameters(List.of());
        summary.setReceiverProperty("receiver");
        summary.setDescription("A short label for an order, provided by the demo entity expert.");
        summary.setSource("\"Order \" + input.receiver.number");
        var member = PlateScriptDefinition.T.create();
        member.setMember(summary);
        addExpert(model, oracle, dev.hiconic.explate.demo.model.OrderSummary.T, member);
        return model;
    }

    private static void addExpert(GmMetaModel model, BasicModelOracle oracle,
            com.braintribe.model.generic.reflection.EntityType<?> type, PlateScriptDefinition definition) {
        var override = GmEntityTypeOverride.T.create();
        override.setEntityType(oracle.findEntityTypeOracle(type).asGmEntityType());
        override.setDeclaringModel(model);
        override.getMetaData().add(definition);
        model.getTypeOverrides().add(override);
    }

    private Order exampleOrder() {
        Address address = Address.T.create();
        address.setStreet("12 River Road");
        address.setCity("Bremen");
        address.setCountry("DE");

        Customer customer = Customer.T.create();
        customer.setFirstName("Ada");
        customer.setLastName("Lovelace");
        customer.setEmail("ada@example.test");
        customer.setAddress(address);

        OrderLine first = OrderLine.T.create();
        first.setProduct("Notebook");
        first.setQuantity(2);
        first.setUnitPrice(new BigDecimal("8.50"));

        OrderLine second = OrderLine.T.create();
        second.setProduct("Pen");
        second.setQuantity(3);
        second.setUnitPrice(new BigDecimal("2.00"));

        Order order = Order.T.create();
        order.setNumber("EX-1024");
        order.setStatus(OrderStatus.CONFIRMED);
        order.setCustomer(customer);
        order.setLines(List.of(first, second));
        order.setPrices(Map.of("Notebook", new BigDecimal("8.50"), "Pen", new BigDecimal("2.00")));
        order.setTotal(new BigDecimal("23.00"));
        byte[] logo = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"48\" height=\"48\"><rect width=\"48\" height=\"48\" rx=\"10\" fill=\"#2d8ab8\"/><text x=\"24\" y=\"32\" text-anchor=\"middle\" font-size=\"23\" fill=\"white\">E</text></svg>".getBytes(StandardCharsets.UTF_8);
        Resource resource = Resource.createTransient(() -> new ByteArrayInputStream(logo));
        resource.setName("explate-demo-logo.svg");
        resource.setMimeType("image/svg+xml");
        resource.setFileSize((long) logo.length);
        order.setLogo(resource);
        return order;
    }
}
