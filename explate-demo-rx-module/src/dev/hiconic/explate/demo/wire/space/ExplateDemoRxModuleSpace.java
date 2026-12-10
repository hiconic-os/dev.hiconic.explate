package dev.hiconic.explate.demo.wire.space;

import java.math.BigDecimal;
import java.util.List;

import com.braintribe.model.meta.GmMetaModel;
import com.braintribe.model.processing.meta.cmd.CmdResolver;
import com.braintribe.model.processing.meta.cmd.CmdResolverImpl;
import com.braintribe.model.processing.meta.oracle.BasicModelOracle;
import com.braintribe.wire.api.annotation.Import;
import com.braintribe.wire.api.annotation.Managed;

import dev.hiconic.explate.api.ExplateContract;
import dev.hiconic.explate.api.ExplateUseCaseDefinition;
import dev.hiconic.explate.demo.model.Address;
import dev.hiconic.explate.demo.model.Customer;
import dev.hiconic.explate.demo.model.Greeting;
import dev.hiconic.explate.demo.model.Order;
import dev.hiconic.explate.demo.model.OrderLine;
import dev.hiconic.explate.demo.model.OrderStatus;
import dev.hiconic.explate.demo.processing.GreetingEvaluator;
import dev.hiconic.template.api.TemplateFactories;
import dev.hiconic.template.model.core.TemplateNode;
import hiconic.rx.module.api.wire.RxModuleContract;

@Managed
public class ExplateDemoRxModuleSpace implements RxModuleContract {
    @Import
    private ExplateContract explate;

    @Override
    public void onDeploy() {
        CmdResolver inputCmd = CmdResolverImpl.create(new BasicModelOracle(Order.T.getModel().getMetaModel())).done();
        CmdResolver expertCmd = CmdResolverImpl.create(new BasicModelOracle(combinedExpertModel())).done();
        var factory = TemplateFactories.html()
                .derive(registry -> registry.registerVdEvaluator(Greeting.T, new GreetingEvaluator()))
                .inputCmdResolver(inputCmd)
                .expertCmdResolver(expertCmd);

        explate.registry().register(new ExplateUseCaseDefinition(
                "sample-order", "Sample order", "Explore a customer, nested address, line items and a demo greeting function.",
                "receipt", Order.T, "html", factory, inputCmd, expertCmd,
                this::exampleOrder,
                "<article>\n  <h1>Order ${input.number}</h1>\n  <p>${(greeting input.customer.firstName)}</p>\n  <p>${input.customer.address.street}, ${input.customer.address.city}</p>\n  <ul>\n  %(for-each input.lines line)<li>${line.quantity} × ${line.product}</li>%(end)\n  </ul>\n</article>"));
    }

    private GmMetaModel combinedExpertModel() {
        GmMetaModel model = GmMetaModel.T.create();
        model.setName("dev.hiconic.explate:demo-experts");
        model.setDependencies(List.of(TemplateNode.T.getModel().getMetaModel(), Greeting.T.getModel().getMetaModel()));
        return model;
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
        order.setTotal(new BigDecimal("23.00"));
        return order;
    }
}
